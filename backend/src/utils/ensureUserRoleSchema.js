const { query } = require('../config/database');

const ROLES = ['admin', 'staff', 'viewer', 'collaborator', 'housekeeping', 'roomtype_viewer'];

/**
 * Đảm bảo cột users.role có đủ các role hệ thống đang dùng
 * (bao gồm 'housekeeping' và 'roomtype_viewer' — tài khoản chỉ xem hạng phòng).
 */
async function ensureUserRoleSchema() {
  const cols = await query(
    `SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'`
  );
  if (!cols.length) return { changed: false };

  const type = String(cols[0].COLUMN_TYPE || '');
  if (!/^enum/i.test(type)) return { changed: false };

  const missing = ROLES.filter((r) => !type.includes(`'${r}'`));
  if (!missing.length) return { changed: false };

  const enumList = ROLES.map((r) => `'${r}'`).join(', ');
  await query(
    `ALTER TABLE users MODIFY COLUMN role ENUM(${enumList}) NOT NULL DEFAULT 'staff'`
  );
  return { changed: true, added: missing };
}

module.exports = { ensureUserRoleSchema, ROLES };
