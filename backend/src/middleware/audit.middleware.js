const { query } = require('../config/database');

// Bảng audit_logs cần có sẵn (xem docs/database-update-notes.txt)
// Middleware ghi lại tất cả thao tác ghi (POST/PUT/PATCH/DELETE)
// Không log nếu request lỗi 4xx/5xx? -> vẫn log để trace lỗi.

const SKIP_PATHS = [
  '/api/auth/login',
  '/api/auth/setup-admin',
  '/api/auth/change-password',
];

function extractEntity(path) {
  // /api/bookings/:id/check-in -> bookings
  const m = path.match(/^\/api\/([^/?]+)/);
  return m ? m[1] : path;
}

function extractEntityId(path) {
  // Tìm UUID trong path nếu có
  const m = path.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return m ? m[0] : null;
}

function safeBody(body) {
  if (!body || typeof body !== 'object') return null;
  const clone = { ...body };
  // Không lưu password/token
  ['password', 'newPassword', 'oldPassword', 'token', 'currentPassword'].forEach((k) => {
    if (clone[k]) clone[k] = '***';
  });
  try {
    const s = JSON.stringify(clone);
    return s.length > 4000 ? s.slice(0, 4000) + '...(truncated)' : s;
  } catch {
    return null;
  }
}

function auditLogger(req, res, next) {
  const method = req.method;
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return next();
  if (SKIP_PATHS.some((p) => req.originalUrl.startsWith(p))) return next();
  if (req.originalUrl.startsWith('/api/audit-logs')) return next();

  const start = Date.now();
  res.on('finish', () => {
    // Fire-and-forget — không block response
    (async () => {
      try {
        const user = req.user || {};
        await query(
          `INSERT INTO audit_logs
            (user_id, user_name, method, path, entity, entity_id, status_code, body, ip, duration_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            user.id || null,
            user.full_name || user.username || null,
            method,
            req.originalUrl.slice(0, 500),
            extractEntity(req.originalUrl),
            extractEntityId(req.originalUrl),
            res.statusCode,
            safeBody(req.body),
            (req.ip || req.headers['x-forwarded-for'] || '').toString().slice(0, 64),
            Date.now() - start,
          ]
        );
      } catch (err) {
        console.error('audit log write failed:', err.message);
      }
    })();
  });
  next();
}

module.exports = { auditLogger };
