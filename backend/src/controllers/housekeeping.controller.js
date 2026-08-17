const { v4: uuidv4 } = require('uuid');
const { query, getConnection } = require('../config/database');
const { ApiError, asyncHandler } = require('../utils/errors');
const { getVietnamToday } = require('../utils/vietnamTime');

let schemaReady = null;

/**
 * Tạo bảng housekeeping_tasks + mở rộng enum role của users để có 'housekeeping'.
 * Chạy 1 lần khi server start (và lazy-guard ở mỗi request đầu tiên).
 */
async function ensureHousekeepingSchema() {
  if (schemaReady) return schemaReady;
  schemaReady = (async () => {
    await query(`CREATE TABLE IF NOT EXISTS housekeeping_tasks (
      id CHAR(36) PRIMARY KEY,
      room_id CHAR(36) NOT NULL,
      booking_id CHAR(36) NULL,
      status ENUM('dirty','cleaning','clean') NOT NULL DEFAULT 'dirty',
      source VARCHAR(32) NOT NULL DEFAULT 'checkout',
      note TEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      cleaned_at DATETIME NULL,
      cleaned_by CHAR(36) NULL,
      cleaned_by_name VARCHAR(255) NULL,
      INDEX idx_hk_room (room_id),
      INDEX idx_hk_status (status),
      INDEX idx_hk_booking (booking_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    await query(`CREATE TABLE IF NOT EXISTS housekeeping_assignments (
      id CHAR(36) PRIMARY KEY,
      work_date DATE NOT NULL,
      room_id CHAR(36) NOT NULL,
      booking_id CHAR(36) NULL,
      user_id CHAR(36) NOT NULL,
      user_name VARCHAR(255) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_hk_assign (work_date, room_id),
      INDEX idx_hk_assign_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    // Bảng giá dịch vụ dọn phòng theo loại phòng (đơn / đôi)
    await query(`CREATE TABLE IF NOT EXISTS housekeeping_rates (
      room_type_id CHAR(36) PRIMARY KEY,
      kind ENUM('single','double') NOT NULL DEFAULT 'single',
      price DECIMAL(12,2) NOT NULL DEFAULT 35000,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);



    // Đồng bộ collation với các bảng cũ (bookings/rooms dùng utf8mb4_unicode_ci).
    // Bảng tạo trước đây có thể là utf8mb4_general_ci → gây lỗi "Illegal mix of collations" khi JOIN.
    for (const t of ['housekeeping_tasks', 'housekeeping_assignments', 'housekeeping_rates']) {
      try {
        const rows = await query(
          `SELECT TABLE_COLLATION AS c FROM information_schema.TABLES
           WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
          [t]
        );
        const col = rows[0]?.c || '';
        if (col && col !== 'utf8mb4_unicode_ci') {
          await query(`ALTER TABLE ${t} CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
          console.log(`✅ Đã chuyển collation bảng ${t} sang utf8mb4_unicode_ci`);
        }
      } catch (err) {
        console.warn(`⚠️  Không thể đồng bộ collation bảng ${t}:`, err.message);
      }
    }


    // Mở rộng enum role nếu cần (bỏ qua nếu cột là VARCHAR)
    try {
      const rows = await query(
        `SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'`
      );
      const colType = rows[0]?.t || '';
      if (colType.startsWith('enum(') && !colType.includes("'housekeeping'")) {
        const values = colType
          .slice(5, -1)
          .split(',')
          .map((v) => v.trim());
        values.push("'housekeeping'");
        await query(`ALTER TABLE users MODIFY role ENUM(${values.join(',')}) NOT NULL DEFAULT 'staff'`);
        console.log('✅ Đã thêm role "housekeeping" vào bảng users');
      }
    } catch (err) {
      console.warn('⚠️  Không thể cập nhật enum role users:', err.message);
    }
  })().catch((err) => {
    schemaReady = null;
    throw err;
  });
  return schemaReady;
}

const DEFAULT_RATES = { single: 35000, double: 45000 };

function guessKind(name = '') {
  const n = String(name).toLowerCase();
  return /đôi|doi|double|twin|family|gia đình|vip|3|4/.test(n) ? 'double' : 'single';
}

/** Đảm bảo mỗi loại phòng đều có 1 dòng giá dọn phòng (mặc định đơn 35k / đôi 45k). */
async function ensureRateRows() {
  await ensureHousekeepingSchema();
  const types = await query('SELECT id, name FROM room_types');
  const existing = await query('SELECT room_type_id FROM housekeeping_rates');
  const have = new Set(existing.map((r) => r.room_type_id));
  for (const t of types) {
    if (have.has(t.id)) continue;
    const kind = guessKind(t.name);
    await query(
      'INSERT IGNORE INTO housekeeping_rates (room_type_id, kind, price) VALUES (?, ?, ?)',
      [t.id, kind, DEFAULT_RATES[kind]]
    );
  }
}

// GET /api/housekeeping/rates — admin xem bảng giá dọn phòng
const getRates = asyncHandler(async (req, res) => {
  await ensureRateRows();
  const rows = await query(
    `SELECT rt.id AS roomTypeId, rt.name AS roomTypeName,
            COALESCE(hr.kind, 'single') AS kind,
            COALESCE(hr.price, 35000) AS price
     FROM room_types rt
     LEFT JOIN housekeeping_rates hr ON hr.room_type_id = rt.id COLLATE utf8mb4_unicode_ci
     ORDER BY rt.name ASC`
  );
  res.json({
    defaults: DEFAULT_RATES,
    rates: rows.map((r) => ({ ...r, price: Number(r.price) })),
  });
});

// PUT /api/housekeeping/rates/:roomTypeId — admin sửa giá / loại
const updateRate = asyncHandler(async (req, res) => {
  await ensureRateRows();
  const { roomTypeId } = req.params;
  const { price, kind } = req.body || {};

  const types = await query('SELECT id, name FROM room_types WHERE id = ?', [roomTypeId]);
  if (types.length === 0) throw new ApiError(404, 'Không tìm thấy loại phòng');

  const nextKind = kind === 'double' || kind === 'single' ? kind : guessKind(types[0].name);
  const nextPrice = Number(price);
  if (!Number.isFinite(nextPrice) || nextPrice < 0) {
    throw new ApiError(400, 'Giá dọn phòng không hợp lệ');
  }

  await query(
    `INSERT INTO housekeeping_rates (room_type_id, kind, price) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE kind = VALUES(kind), price = VALUES(price)`,
    [roomTypeId, nextKind, nextPrice]
  );

  res.json({ message: 'Đã cập nhật giá dịch vụ dọn phòng' });
});

// GET /api/housekeeping/report?year=YYYY&month=YYYY-MM — admin xem doanh thu dịch vụ dọn phòng
const getRateReport = asyncHandler(async (req, res) => {
  await ensureRateRows();

  const today = getVietnamToday();
  const year = /^\d{4}$/.test(String(req.query.year || ''))
    ? String(req.query.year)
    : today.slice(0, 4);
  const month = /^\d{4}-\d{2}$/.test(String(req.query.month || ''))
    ? String(req.query.month)
    : `${year}-${today.slice(5, 7)}`;

  const base = `
    FROM housekeeping_tasks t
    JOIN rooms r ON r.id = t.room_id COLLATE utf8mb4_unicode_ci
    LEFT JOIN housekeeping_rates hr ON hr.room_type_id = r.room_type_id COLLATE utf8mb4_unicode_ci
    WHERE t.status = 'clean' AND t.cleaned_at IS NOT NULL`;

  // Tổng theo từng tháng trong năm
  const monthly = await query(
    `SELECT DATE_FORMAT(t.cleaned_at, '%Y-%m') AS month,
            COUNT(*) AS count,
            SUM(COALESCE(hr.price, 35000)) AS total
     ${base} AND YEAR(t.cleaned_at) = ?
     GROUP BY month ORDER BY month ASC`,
    [year]
  );

  // Chi tiết tháng đang chọn: theo nhân viên
  const byStaff = await query(
    `SELECT COALESCE(t.cleaned_by_name, 'Không rõ') AS name,
            COUNT(*) AS count,
            SUM(COALESCE(hr.price, 35000)) AS total
     ${base} AND DATE_FORMAT(t.cleaned_at, '%Y-%m') = ?
     GROUP BY name ORDER BY total DESC`,
    [month]
  );

  // Chi tiết tháng đang chọn: theo loại phòng
  const byType = await query(
    `SELECT COALESCE(rt.name, 'Chưa gán loại') AS roomTypeName,
            COALESCE(hr.kind, 'single') AS kind,
            COALESCE(hr.price, 35000) AS price,
            COUNT(*) AS count,
            SUM(COALESCE(hr.price, 35000)) AS total
     FROM housekeeping_tasks t
     JOIN rooms r ON r.id = t.room_id COLLATE utf8mb4_unicode_ci
     LEFT JOIN housekeeping_rates hr ON hr.room_type_id = r.room_type_id COLLATE utf8mb4_unicode_ci
     LEFT JOIN room_types rt ON rt.id = r.room_type_id COLLATE utf8mb4_unicode_ci
     WHERE t.status = 'clean' AND t.cleaned_at IS NOT NULL
       AND DATE_FORMAT(t.cleaned_at, '%Y-%m') = ?
     GROUP BY roomTypeName, kind, price`,
    [month]
  );

  // Danh sách phòng đã dọn trong ngày hôm nay
  const todayRooms = await query(
    `SELECT r.room_number AS roomNumber,
            COALESCE(rt.name, 'Chưa gán loại') AS roomTypeName,
            COALESCE(hr.kind, 'single') AS kind,
            COALESCE(hr.price, 35000) AS price,
            COALESCE(t.cleaned_by_name, 'Không rõ') AS cleanedByName,
            t.cleaned_at AS cleanedAt
     FROM housekeeping_tasks t
     JOIN rooms r ON r.id = t.room_id COLLATE utf8mb4_unicode_ci
     LEFT JOIN housekeeping_rates hr ON hr.room_type_id = r.room_type_id COLLATE utf8mb4_unicode_ci
     LEFT JOIN room_types rt ON rt.id = r.room_type_id COLLATE utf8mb4_unicode_ci
     WHERE t.status = 'clean' AND t.cleaned_at IS NOT NULL
       AND DATE(t.cleaned_at) = ?
     ORDER BY t.cleaned_at DESC`,
    [today]
  );

  // Phòng trả từ hôm trước nhưng chưa dọn → dời sang hôm nay/ngày mai
  const carriedOver = await query(
    `SELECT r.room_number AS roomNumber,
            COALESCE(rt.name, 'Chưa gán loại') AS roomTypeName,
            COALESCE(hr.price, 35000) AS price,
            t.created_at AS dirtySince,
            t.status AS status
     FROM housekeeping_tasks t
     JOIN rooms r ON r.id = t.room_id COLLATE utf8mb4_unicode_ci
     LEFT JOIN housekeeping_rates hr ON hr.room_type_id = r.room_type_id COLLATE utf8mb4_unicode_ci
     LEFT JOIN room_types rt ON rt.id = r.room_type_id COLLATE utf8mb4_unicode_ci
     WHERE t.status <> 'clean' AND DATE(t.created_at) < ?
     ORDER BY t.created_at ASC`,
    [today]
  );

  const num = (rows) =>
    rows.map((r) => ({ ...r, count: Number(r.count), total: Number(r.total || 0) }));

  const monthlyRows = num(monthly);
  const staffRows = num(byStaff);
  const todayRows = todayRooms.map((r) => ({ ...r, price: Number(r.price || 0) }));

  res.json({
    year,
    month,
    today,
    monthly: monthlyRows,
    monthTotal: staffRows.reduce((s, r) => s + r.total, 0),
    monthCount: staffRows.reduce((s, r) => s + r.count, 0),
    yearTotal: monthlyRows.reduce((s, r) => s + r.total, 0),
    byStaff: staffRows,
    byType: num(byType).map((r) => ({ ...r, price: Number(r.price) })),
    todayRooms: todayRows,
    todayCount: todayRows.length,
    todayTotal: todayRows.reduce((s, r) => s + r.price, 0),
    carriedOver: carriedOver.map((r) => ({ ...r, price: Number(r.price || 0) })),
  });

});


/**
 * Tạo task dọn phòng khi khách check-out.
 * Gọi được cả trong transaction (truyền conn) lẫn ngoài.
 */
async function createTasksForBooking(bookingId, conn = null) {
  const exec = conn
    ? (sql, params) => conn.execute(sql, params).then(([r]) => r)
    : (sql, params) => query(sql, params);

  try {
    await ensureHousekeepingSchema();

    const rooms = await exec(
      `SELECT room_id FROM bookings WHERE id = ? AND room_id IS NOT NULL
       UNION
       SELECT room_id FROM booking_rooms WHERE booking_id = ? AND room_id IS NOT NULL`,
      [bookingId, bookingId]
    );

    let created = 0;
    for (const r of rooms) {
      // Không tạo trùng nếu phòng đang có task chưa dọn
      const open = await exec(
        `SELECT id FROM housekeeping_tasks WHERE room_id = ? AND status <> 'clean' LIMIT 1`,
        [r.room_id]
      );
      if (open.length > 0) continue;

      await exec(
        `INSERT INTO housekeeping_tasks (id, room_id, booking_id, status, source)
         VALUES (?, ?, ?, 'dirty', 'checkout')`,
        [uuidv4(), r.room_id, bookingId]
      );
      created += 1;
    }
    console.log(`🧹 Housekeeping: booking ${bookingId} → ${rooms.length} phòng, tạo ${created} task cần dọn`);
  } catch (err) {
    // Không được làm hỏng luồng check-out vì lỗi buồng phòng
    console.error('Housekeeping task creation error:', err.message, err.code || '');
  }

}

/**
 * Khi booking đổi ngày trả phòng (gia hạn / rút ngắn) hoặc đổi phòng:
 * dời luôn lịch "nhận dọn" sang ngày mới để không ai bị lịch cũ sai.
 */
async function syncAssignmentsForBooking(bookingId, newCheckOutDate) {
  try {
    await ensureHousekeepingSchema();
    if (!newCheckOutDate) return;
    const date = String(newCheckOutDate).slice(0, 10);

    const assigns = await query(
      'SELECT id, room_id, work_date FROM housekeeping_assignments WHERE booking_id = ?',
      [bookingId]
    );
    let released = 0;
    for (const a of assigns) {
      const cur = a.work_date instanceof Date
        ? a.work_date.toISOString().slice(0, 10)
        : String(a.work_date).slice(0, 10);
      if (cur === date) continue;
      // Khách gia hạn / đổi ngày trả phòng → việc dọn dời sang ngày mới và
      // trở lại trạng thái "chưa ai nhận" để nhân viên chủ động nhận lại.
      await query('DELETE FROM housekeeping_assignments WHERE id = ?', [a.id]);
      released += 1;
    }
    if (released > 0) {
      console.log(
        `🧹 Housekeeping: booking ${bookingId} đổi ngày trả sang ${date} → bỏ ${released} lượt nhận dọn cũ (chưa ai nhận)`
      );
    }
  } catch (err) {
    console.error('Housekeeping assignment sync error:', err.message);
  }
}

// GET /api/housekeeping — danh sách tình trạng tất cả phòng
const getRoomStatus = asyncHandler(async (req, res) => {
  await ensureHousekeepingSchema();

  // Lấy phòng trước (luôn hoạt động kể cả khi chưa có task nào)
  const rooms = await query(
    `SELECT id AS room_id, room_number, status AS room_status FROM rooms ORDER BY room_number ASC`
  );

  // Task mới nhất theo phòng — dùng subquery theo id để tránh lỗi khi created_at trùng nhau
  let tasks = [];
  try {
    tasks = await query(
      `SELECT t.id AS task_id, t.room_id, t.status AS task_status, t.created_at AS dirty_since,
              t.cleaned_at, t.cleaned_by_name, t.note, t.booking_id,
              b.guest_name, b.check_in_date, b.check_in_time, b.check_out_date, b.check_out_time
       FROM housekeeping_tasks t
       LEFT JOIN bookings b ON b.id = t.booking_id COLLATE utf8mb4_unicode_ci
       WHERE t.id = (
         SELECT h.id FROM housekeeping_tasks h
         WHERE h.room_id = t.room_id
         ORDER BY h.created_at DESC, h.id DESC
         LIMIT 1
       )`
    );
  } catch (err) {
    console.error('Housekeeping status query error:', err.message);
  }

  const byRoom = new Map(tasks.map((t) => [t.room_id, t]));

  const result = rooms.map((r) => {
    const t = byRoom.get(r.room_id) || {};
    return {
      roomId: r.room_id,
      roomNumber: r.room_number,
      roomStatus: r.room_status,
      taskId: t.task_id ?? null,
      status: t.task_status || 'clean',
      dirtySince: t.dirty_since ?? null,
      cleanedAt: t.cleaned_at ?? null,
      cleanedByName: t.cleaned_by_name ?? null,
      note: t.note ?? null,
      bookingId: t.booking_id ?? null,
      guestName: t.guest_name ?? null,
      checkInDate: t.check_in_date ?? null,
      checkInTime: t.check_in_time ?? null,
      checkOutDate: t.check_out_date ?? null,
      checkOutTime: t.check_out_time ?? null,
    };
  });

  result.sort((a, b) => {
    const ad = a.status !== 'clean' ? 0 : 1;
    const bd = b.status !== 'clean' ? 0 : 1;
    if (ad !== bd) return ad - bd;
    return String(a.roomNumber).localeCompare(String(b.roomNumber), 'vi', { numeric: true });
  });

  res.json(result);
});

// GET /api/housekeeping/upcoming?date=YYYY-MM-DD — phòng sẽ cần dọn (mặc định: ngày mai)
const getUpcoming = asyncHandler(async (req, res) => {
  const today = getVietnamToday();
  let date = req.query.date;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    date = d.toISOString().slice(0, 10);
  }

  const rows = await query(
    `SELECT r.id AS room_id, r.room_number, b.id AS booking_id, b.guest_name,
            b.check_in_date, b.check_in_time, b.check_out_date, b.check_out_time, b.status
     FROM bookings b
     JOIN rooms r ON r.id = b.room_id
     WHERE b.check_out_date = ? AND b.status IN ('confirmed','checked_in')
     UNION
     SELECT r.id AS room_id, r.room_number, b.id AS booking_id, b.guest_name,
            b.check_in_date, b.check_in_time, b.check_out_date, b.check_out_time, b.status
     FROM booking_rooms br
     JOIN bookings b ON b.id = br.booking_id
     JOIN rooms r ON r.id = br.room_id
     WHERE b.check_out_date = ? AND b.status IN ('confirmed','checked_in')`,
    [date, date]
  );

  rows.sort((a, b) =>
    String(a.room_number).localeCompare(String(b.room_number), 'vi', { numeric: true })
  );

  let assigns = [];
  try {
    assigns = await query(
      `SELECT room_id, user_id, user_name, created_at FROM housekeeping_assignments WHERE work_date = ?`,
      [date]
    );
  } catch (err) {
    console.error('Housekeeping assignment query error:', err.message);
  }
  const byRoom = new Map(assigns.map((a) => [a.room_id, a]));

  res.json({
    date,
    rooms: rows.map((r) => {
      const a = byRoom.get(r.room_id);
      return {
        roomId: r.room_id,
        roomNumber: r.room_number,
        bookingId: r.booking_id,
        guestName: r.guest_name,
        checkInDate: r.check_in_date,
        checkInTime: r.check_in_time,
        checkOutDate: r.check_out_date,
        checkOutTime: r.check_out_time,
        bookingStatus: r.status,
        assignedTo: a ? a.user_id : null,
        assignedToName: a ? a.user_name : null,
        assignedAt: a ? a.created_at : null,
      };
    }),
  });
});

// POST /api/housekeeping/assignments — nhân viên nhận việc dọn phòng cho 1 ngày
const claimAssignment = asyncHandler(async (req, res) => {
  await ensureHousekeepingSchema();
  const { roomId, bookingId } = req.body || {};
  let date = req.body?.date;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
    throw new ApiError(400, 'Ngày nhận việc không hợp lệ');
  }

  const rooms = await query('SELECT id, room_number FROM rooms WHERE id = ?', [roomId]);
  if (rooms.length === 0) throw new ApiError(404, 'Không tìm thấy phòng');

  const existing = await query(
    'SELECT user_id, user_name FROM housekeeping_assignments WHERE work_date = ? AND room_id = ?',
    [date, roomId]
  );
  if (existing.length > 0 && existing[0].user_id !== req.user.id) {
    throw new ApiError(409, `Phòng này đã được ${existing[0].user_name || 'nhân viên khác'} nhận`);
  }
  if (existing.length > 0) {
    return res.json({ message: 'Bạn đã nhận phòng này rồi' });
  }

  await query(
    `INSERT INTO housekeeping_assignments (id, work_date, room_id, booking_id, user_id, user_name)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [uuidv4(), date, roomId, bookingId || null, req.user.id, req.user.full_name || req.user.username]
  );

  res.status(201).json({ message: `Bạn đã nhận dọn phòng ${rooms[0].room_number}` });
});

// DELETE /api/housekeeping/assignments — bỏ nhận việc
const releaseAssignment = asyncHandler(async (req, res) => {
  await ensureHousekeepingSchema();
  const roomId = req.body?.roomId || req.query.roomId;
  const date = req.body?.date || req.query.date;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
    throw new ApiError(400, 'Ngày không hợp lệ');
  }

  const existing = await query(
    'SELECT id, user_id, user_name FROM housekeeping_assignments WHERE work_date = ? AND room_id = ?',
    [date, roomId]
  );
  if (existing.length === 0) return res.json({ message: 'Chưa có ai nhận phòng này' });

  if (existing[0].user_id !== req.user.id && req.user.role !== 'admin') {
    throw new ApiError(403, 'Chỉ người nhận việc hoặc quản trị viên mới được hủy');
  }

  await query('DELETE FROM housekeeping_assignments WHERE id = ?', [existing[0].id]);
  res.json({ message: 'Đã hủy nhận việc' });
});



// POST /api/housekeeping/rooms/:roomId/clean — đánh dấu đã dọn
const markClean = asyncHandler(async (req, res) => {
  await ensureHousekeepingSchema();
  const { roomId } = req.params;
  const { note } = req.body || {};

  const rooms = await query('SELECT id FROM rooms WHERE id = ?', [roomId]);
  if (rooms.length === 0) throw new ApiError(404, 'Không tìm thấy phòng');

  const open = await query(
    `SELECT id FROM housekeeping_tasks WHERE room_id = ? AND status <> 'clean'
     ORDER BY created_at DESC LIMIT 1`,
    [roomId]
  );

  if (open.length === 0) {
    // Phòng vốn đã sạch — ghi nhận 1 bản ghi "clean" để có lịch sử
    await query(
      `INSERT INTO housekeeping_tasks (id, room_id, status, source, note, cleaned_at, cleaned_by, cleaned_by_name)
       VALUES (?, ?, 'clean', 'manual', ?, NOW(), ?, ?)`,
      [uuidv4(), roomId, note || null, req.user.id, req.user.full_name || req.user.username]
    );
  } else {
    await query(
      `UPDATE housekeeping_tasks
       SET status = 'clean', cleaned_at = NOW(), cleaned_by = ?, cleaned_by_name = ?,
           note = COALESCE(?, note)
       WHERE id = ?`,
      [req.user.id, req.user.full_name || req.user.username, note || null, open[0].id]
    );
  }

  res.json({ message: 'Đã đánh dấu phòng đã dọn' });
});

// POST /api/housekeeping/rooms/:roomId/dirty — đánh dấu cần dọn (thủ công)
const markDirty = asyncHandler(async (req, res) => {
  await ensureHousekeepingSchema();
  const { roomId } = req.params;
  const { note } = req.body || {};

  const rooms = await query('SELECT id FROM rooms WHERE id = ?', [roomId]);
  if (rooms.length === 0) throw new ApiError(404, 'Không tìm thấy phòng');

  const open = await query(
    `SELECT id FROM housekeeping_tasks WHERE room_id = ? AND status <> 'clean' LIMIT 1`,
    [roomId]
  );
  if (open.length > 0) {
    return res.json({ message: 'Phòng đã ở trạng thái cần dọn' });
  }

  await query(
    `INSERT INTO housekeeping_tasks (id, room_id, status, source, note)
     VALUES (?, ?, 'dirty', 'manual', ?)`,
    [uuidv4(), roomId, note || null]
  );

  res.status(201).json({ message: 'Đã đánh dấu phòng cần dọn' });
});

// GET /api/housekeeping/history?from=YYYY-MM-DD&to=YYYY-MM-DD&staff=...
// Admin: xem ai đã dọn phòng nào trong khoảng ngày bất kỳ.
const getHistory = asyncHandler(async (req, res) => {
  await ensureRateRows();

  const today = getVietnamToday();
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  let from = isDate(req.query.from) ? String(req.query.from) : today;
  let to = isDate(req.query.to) ? String(req.query.to) : from;
  if (to < from) [from, to] = [to, from];

  const staff = String(req.query.staff || '').trim();
  const params = [from, to];
  let staffFilter = '';
  if (staff) {
    staffFilter = ' AND COALESCE(t.cleaned_by_name, ?) LIKE ?';
    params.push('Không rõ', `%${staff}%`);
  }

  const rows = await query(
    `SELECT t.id,
            r.room_number AS roomNumber,
            COALESCE(rt.name, 'Chưa gán loại') AS roomTypeName,
            COALESCE(hr.kind, 'single') AS kind,
            COALESCE(hr.price, 35000) AS price,
            COALESCE(t.cleaned_by_name, 'Không rõ') AS cleanedByName,
            t.cleaned_at AS cleanedAt,
            t.note AS note
     FROM housekeeping_tasks t
     JOIN rooms r ON r.id = t.room_id COLLATE utf8mb4_unicode_ci
     LEFT JOIN housekeeping_rates hr ON hr.room_type_id = r.room_type_id COLLATE utf8mb4_unicode_ci
     LEFT JOIN room_types rt ON rt.id = r.room_type_id COLLATE utf8mb4_unicode_ci
     WHERE t.status = 'clean' AND t.cleaned_at IS NOT NULL
       AND DATE(t.cleaned_at) BETWEEN ? AND ?${staffFilter}
     ORDER BY t.cleaned_at DESC
     LIMIT 1000`,
    params
  );

  const items = rows.map((r) => ({ ...r, price: Number(r.price || 0) }));

  // Gom nhóm theo nhân viên
  const staffMap = new Map();
  const dayMap = new Map();
  for (const it of items) {
    const s = staffMap.get(it.cleanedByName) || { name: it.cleanedByName, count: 0, total: 0 };
    s.count += 1;
    s.total += it.price;
    staffMap.set(it.cleanedByName, s);

    const dateKey = it.cleanedAt ? String(it.cleanedAt).slice(0, 10) : '—';
    const d = dayMap.get(dateKey) || { date: dateKey, count: 0, total: 0 };
    d.count += 1;
    d.total += it.price;
    dayMap.set(dateKey, d);
  }

  res.json({
    from,
    to,
    staff: staff || null,
    items,
    count: items.length,
    total: items.reduce((s, r) => s + r.price, 0),
    byStaff: [...staffMap.values()].sort((a, b) => b.total - a.total),
    byDate: [...dayMap.values()].sort((a, b) => (a.date < b.date ? 1 : -1)),
  });
});

module.exports = {
  ensureHousekeepingSchema,
  createTasksForBooking,
  syncAssignmentsForBooking,
  getRoomStatus,
  getUpcoming,
  claimAssignment,
  releaseAssignment,
  markClean,
  markDirty,
  getRates,
  updateRate,
  getRateReport,
  getHistory,
};
