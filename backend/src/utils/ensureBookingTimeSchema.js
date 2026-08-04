const { query } = require('../config/database');

/**
 * Đảm bảo bảng bookings có cột check_in_time / check_out_time.
 * Nếu DB cũ chưa có 2 cột này thì mọi logic "giờ linh hoạt" (check-in sớm,
 * check-out trễ) sẽ bị bỏ qua → lịch tổng quan hiển thị sai phòng trống.
 */
async function ensureBookingTimeSchema() {
  const cols = await query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bookings'
       AND COLUMN_NAME IN ('check_in_time', 'check_out_time')`
  );
  const have = new Set(cols.map((c) => c.COLUMN_NAME));

  if (!have.has('check_in_time')) {
    await query(
      `ALTER TABLE bookings ADD COLUMN check_in_time TIME NOT NULL DEFAULT '14:00:00' AFTER check_out_date`
    );
  }
  if (!have.has('check_out_time')) {
    await query(
      `ALTER TABLE bookings ADD COLUMN check_out_time TIME NOT NULL DEFAULT '12:00:00' AFTER check_in_time`
    );
  }

  return { added: ['check_in_time', 'check_out_time'].filter((c) => !have.has(c)) };
}

module.exports = { ensureBookingTimeSchema };
