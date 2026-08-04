const { v4: uuidv4 } = require('uuid');
const { query, getConnection } = require('../config/database');
const { ApiError, asyncHandler } = require('../utils/errors');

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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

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
    }
  } catch (err) {
    // Không được làm hỏng luồng check-out vì lỗi buồng phòng
    console.error('Housekeeping task creation error:', err.message);
  }
}

// GET /api/housekeeping — danh sách tình trạng tất cả phòng
const getRoomStatus = asyncHandler(async (req, res) => {
  await ensureHousekeepingSchema();

  const rooms = await query(
    `SELECT r.id AS room_id, r.room_number, r.status AS room_status,
            t.id AS task_id, t.status AS task_status, t.created_at AS dirty_since,
            t.cleaned_at, t.cleaned_by_name, t.note, t.booking_id,
            b.guest_name, b.check_out_date
     FROM rooms r
     LEFT JOIN (
       SELECT h1.* FROM housekeeping_tasks h1
       JOIN (
         SELECT room_id, MAX(created_at) AS mx
         FROM housekeeping_tasks GROUP BY room_id
       ) h2 ON h2.room_id = h1.room_id AND h2.mx = h1.created_at
     ) t ON t.room_id = r.id
     LEFT JOIN bookings b ON b.id = t.booking_id
     ORDER BY (t.status IS NOT NULL AND t.status <> 'clean') DESC, r.room_number ASC`
  );

  res.json(
    rooms.map((r) => ({
      roomId: r.room_id,
      roomNumber: r.room_number,
      roomStatus: r.room_status,
      taskId: r.task_id,
      status: r.task_status || 'clean',
      dirtySince: r.dirty_since,
      cleanedAt: r.cleaned_at,
      cleanedByName: r.cleaned_by_name,
      note: r.note,
      bookingId: r.booking_id,
      guestName: r.guest_name,
      checkOutDate: r.check_out_date,
    }))
  );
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

module.exports = {
  ensureHousekeepingSchema,
  createTasksForBooking,
  getRoomStatus,
  markClean,
  markDirty,
};
