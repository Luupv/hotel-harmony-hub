const { query } = require('../config/database');

/**
 * Cho phép phòng phụ và xe máy có ngày/giờ riêng (linh hoạt) thay vì luôn
 * bám theo ngày của booking chính.
 *  - booking_rooms: check_in_date / check_out_date / check_in_time / check_out_time
 *  - booking_motorbikes: start_time / end_time
 * Cột NULL = dùng theo booking chính (tương thích ngược dữ liệu cũ).
 */
async function ensureFlexibleItemSchema() {
  const added = [];

  const getCols = async (table) => {
    const rows = await query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [table]
    );
    return new Set(rows.map((r) => r.COLUMN_NAME));
  };

  const brCols = await getCols('booking_rooms');
  const brAdds = [
    ['check_in_date', 'DATE NULL'],
    ['check_out_date', 'DATE NULL'],
    ['check_in_time', "TIME NULL DEFAULT '14:00:00'"],
    ['check_out_time', "TIME NULL DEFAULT '12:00:00'"],
  ];
  for (const [col, def] of brAdds) {
    if (brCols.size && !brCols.has(col)) {
      await query(`ALTER TABLE booking_rooms ADD COLUMN ${col} ${def}`);
      added.push(`booking_rooms.${col}`);
    }
  }

  const bmCols = await getCols('booking_motorbikes');
  const bmAdds = [
    ['start_time', "TIME NULL DEFAULT '14:00:00'"],
    ['end_time', "TIME NULL DEFAULT '12:00:00'"],
  ];
  for (const [col, def] of bmAdds) {
    if (bmCols.size && !bmCols.has(col)) {
      await query(`ALTER TABLE booking_motorbikes ADD COLUMN ${col} ${def}`);
      added.push(`booking_motorbikes.${col}`);
    }
  }

  return { added };
}

module.exports = { ensureFlexibleItemSchema };
