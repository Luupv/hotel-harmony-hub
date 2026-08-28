const path = require('path');
// Load .env bằng đường dẫn tuyệt đối để PM2 chạy từ bất kỳ cwd nào cũng đọc được
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

if (!process.env.DB_PASSWORD) {
  console.warn('[env] ⚠️  DB_PASSWORD chưa được nạp. Kiểm tra file:', path.resolve(__dirname, '../.env'));
}

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');

const { testConnection, pool, query: dbQuery } = require('./config/database');
const authRoutes = require('./routes/auth.routes');
const userRoutes = require('./routes/user.routes');
const roomTypeRoutes = require('./routes/roomType.routes');
const roomRoutes = require('./routes/room.routes');
const motorbikeRoutes = require('./routes/motorbike.routes');
const bookingRoutes = require('./routes/booking.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const reportRoutes = require('./routes/report.routes');
const pricePresetRoutes = require('./routes/pricePreset.routes');
const icalRoutes = require('./routes/ical.routes');
const sheetWebhookRoutes = require('./routes/webhook.routes');
const auditRoutes = require('./routes/audit.routes');
const optimizationRoutes = require('./routes/optimization.routes');
const housekeepingRoutes = require('./routes/housekeeping.routes');
const { auditLogger } = require('./middleware/audit.middleware');
const { scheduleWebhookSync, ensureSettingsTable } = require('./controllers/webhook.controller');
const { ensureHousekeepingSchema } = require('./controllers/housekeeping.controller');
const { ensureBookingTimeSchema } = require('./utils/ensureBookingTimeSchema');
const { ensureUserRoleSchema } = require('./utils/ensureUserRoleSchema');
const { ensureFlexibleItemSchema } = require('./utils/ensureFlexibleItemSchema');



const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(helmet());
app.use(compression()); // gzip mọi response — giảm 60-80% payload JSON
const corsOrigin = process.env.CORS_ORIGIN;
if (!corsOrigin && process.env.NODE_ENV === 'production') {
  console.error('❌ CORS_ORIGIN is required in production. Aborting.');
  process.exit(1);
}
app.use(cors({
  origin: corsOrigin || 'http://localhost:5173',
  credentials: true
}));
// Verbose log in dev, compact in prod to reduce disk usage.
app.use(morgan(process.env.NODE_ENV === 'production' ? 'tiny' : 'combined'));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Health check
app.get('/health', async (req, res) => {
  // Ping thật DB để load balancer / uptime monitor biết backend "sống nhưng DB chết".
  try {
    await dbQuery('SELECT 1');
    res.json({ status: 'ok', db: 'up', timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({ status: 'degraded', db: 'down', error: err.message });
  }
});

// Audit middleware — ghi log tất cả POST/PUT/PATCH/DELETE (sau authenticate ở từng route)
app.use(auditLogger);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/room-types', roomTypeRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/motorbikes', motorbikeRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/price-presets', pricePresetRoutes);
app.use('/api/ical', icalRoutes);
app.use('/api/sheet-webhook', sheetWebhookRoutes);
app.use('/api/audit-logs', auditRoutes);
app.use('/api/optimization', optimizationRoutes);
app.use('/api/housekeeping', housekeepingRoutes);

// 404 Handler
app.use((req, res) => {
  res.status(404).json({ error: 'Không tìm thấy đường dẫn' });
});

// Global Error Handler — chuẩn hoá lỗi qua ApiError.
const { ApiError, normalizeError } = require('./utils/errors');
app.use((err, req, res, next) => {
  const isProd = process.env.NODE_ENV === 'production';

  // Nếu lỗi đã là ApiError hoặc match được pattern quen thuộc → dùng thông báo an toàn.
  const normalized = err instanceof ApiError ? err : normalizeError(err);

  if (normalized) {
    // Log chi tiết ở server, chỉ trả message thân thiện cho client.
    if (normalized.status >= 500) {
      console.error('[API 5xx]', req.method, req.originalUrl, err);
    } else {
      console.warn('[API 4xx]', req.method, req.originalUrl, normalized.message);
    }
    return res.status(normalized.status).json({
      error: normalized.message,
      ...(normalized.meta && !isProd ? { meta: normalized.meta } : {}),
    });
  }

  // Lỗi không nhận diện được → 500 + hide stack ở prod.
  console.error('[API 500]', req.method, req.originalUrl, err);
  return res.status(err.status || 500).json({
    error: isProd ? 'Đã có lỗi xảy ra, vui lòng thử lại.' : (err.message || 'Internal server error'),
    ...(isProd ? {} : { stack: err.stack }),
  });
});

// Auto-sync iCal sources every 5 minutes
const { syncSource: syncIcalSourceRaw, syncSourceWithRetry } = require('./controllers/ical.controller');
const syncIcalSource = syncSourceWithRetry || syncIcalSourceRaw;
// Import qua require lazy để tránh circular; hàm này ghi last_error vào DB.
let _recordSyncError = null;
function getRecordSyncError() {
  if (!_recordSyncError) {
    try { _recordSyncError = require('./controllers/ical.controller').recordSyncError || null; }
    catch { _recordSyncError = null; }
  }
  return _recordSyncError;
}

// Guard chống chạy chồng khi lần sync trước chưa xong (URL chậm / server restart liên tục).
let icalSyncRunning = false;
async function autoSyncIcal() {
  if (icalSyncRunning) {
    console.log('⏭️  Bỏ qua auto-sync iCal: lần trước chưa xong');
    return;
  }
  icalSyncRunning = true;
  try {
    const sources = await dbQuery('SELECT * FROM ical_sources');
    const results = await Promise.allSettled(sources.map((s) => syncIcalSource(s)));
    const recordErr = getRecordSyncError();
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      const src = sources[i];
      if (r.status === 'fulfilled') {
        console.log(`✅ Auto-sync iCal: ${src.source_name} (room ${src.room_id})`);
      } else {
        const msg = r.reason?.message || String(r.reason);
        console.error(`❌ Auto-sync iCal failed: ${src.source_name}`, msg);
        if (recordErr) await recordErr(src.id, r.reason).catch(() => {});
      }
    }
  } catch (err) {
    console.error('❌ Auto-sync iCal error:', err.message);
  } finally {
    icalSyncRunning = false;
  }
}

// Start server
async function startServer() {
  try {
    await testConnection();
    console.log('✅ Database connected successfully');

    const server = app.listen(PORT, () => {
      console.log(`🚀 Server running on http://localhost:${PORT}`);
      console.log(`📝 Environment: ${process.env.NODE_ENV || 'development'}`);
    });

    // Start auto-sync iCal every 5 minutes
    const icalInterval = setInterval(autoSyncIcal, 5 * 60 * 1000);
    console.log('🔄 iCal auto-sync enabled (every 5 minutes)');
    // Run first sync after 30 seconds
    setTimeout(autoSyncIcal, 30 * 1000);
    try {
      const r = await ensureBookingTimeSchema();
      if (r.added.length) console.log('🕒 Đã thêm cột giờ vào bookings:', r.added.join(', '));
      else console.log('🕒 Cột giờ check-in/out sẵn sàng');
    } catch (err) {
      console.error('⚠️ Không kiểm tra được cột giờ bookings:', err.message || err);
    }

    try {
      const rr = await ensureUserRoleSchema();
      if (rr.changed) console.log('👤 Đã cập nhật danh sách role:', (rr.added || []).join(', '));
    } catch (err) {
      console.error('⚠️ Không cập nhật được enum role:', err.message || err);
    }

    try {
      const rf = await ensureFlexibleItemSchema();
      if (rf.added.length) console.log('🛵 Đã thêm cột ngày/giờ linh hoạt:', rf.added.join(', '));
      else console.log('🛵 Ngày/giờ linh hoạt cho phòng phụ & xe máy sẵn sàng');
    } catch (err) {
      console.error('⚠️ Không kiểm tra được cột ngày/giờ linh hoạt:', err.message || err);
    }



    try {
      await ensureHousekeepingSchema();
      console.log('🧹 Housekeeping schema sẵn sàng');
    } catch (err) {
      console.error('⚠️ Không khởi tạo được bảng buồng phòng:', err.message || err);
    }

    try {
      await ensureSettingsTable();
      scheduleWebhookSync();
      console.log('🔄 Sheet webhook sync scheduled (mỗi 10 phút, chạy khi có URL)');
    } catch (err) {
      console.error('⚠️ Không khởi tạo được sheet webhook:', err.message || err);
    }

    // Graceful shutdown — chờ request đang xử lý xong rồi mới đóng pool.
    const shutdown = async (signal) => {
      console.log(`\n📴 Nhận ${signal}, đóng server…`);
      clearInterval(icalInterval);
      server.close(async () => {
        try {
          await pool.end();
          console.log('✅ Đã đóng DB pool. Bye.');
          process.exit(0);
        } catch (err) {
          console.error('❌ Lỗi đóng DB pool:', err);
          process.exit(1);
        }
      });
      // Cứng: nếu 10s vẫn còn request treo thì force exit
      setTimeout(() => {
        console.error('⏱️  Force exit sau 10s');
        process.exit(1);
      }, 10_000).unref();
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

startServer();
