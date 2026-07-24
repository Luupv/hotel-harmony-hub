const { query } = require('../config/database');

async function list(req, res) {
  try {
    const {
      userId,
      method,
      entity,
      dateFrom,
      dateTo,
      search,
      limit = 100,
      offset = 0,
    } = req.query;

    const where = [];
    const params = [];

    if (userId) { where.push('user_id = ?'); params.push(userId); }
    if (method) { where.push('method = ?'); params.push(method); }
    if (entity) { where.push('entity = ?'); params.push(entity); }
    if (dateFrom) { where.push('created_at >= ?'); params.push(dateFrom + ' 00:00:00'); }
    if (dateTo) { where.push('created_at <= ?'); params.push(dateTo + ' 23:59:59'); }
    if (search) {
      where.push('(path LIKE ? OR user_name LIKE ? OR body LIKE ?)');
      const s = `%${search}%`;
      params.push(s, s, s);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const lim = Math.min(500, Math.max(1, parseInt(limit, 10) || 100));
    const off = Math.max(0, parseInt(offset, 10) || 0);

    const [rows, countRow] = await Promise.all([
      query(
        `SELECT id, user_id, user_name, method, path, entity, entity_id,
                status_code, body, ip, duration_ms, created_at
         FROM audit_logs
         ${whereSql}
         ORDER BY created_at DESC
         LIMIT ${lim} OFFSET ${off}`,
        params
      ),
      query(`SELECT COUNT(*) AS total FROM audit_logs ${whereSql}`, params),
    ]);

    res.json({ items: rows, total: Number(countRow[0]?.total || 0), limit: lim, offset: off });
  } catch (err) {
    console.error('audit list error:', err);
    res.status(500).json({ error: 'Lỗi lấy nhật ký thao tác' });
  }
}

async function filters(req, res) {
  try {
    const [users, entities] = await Promise.all([
      query(`SELECT DISTINCT user_id, user_name FROM audit_logs
             WHERE user_id IS NOT NULL ORDER BY user_name ASC LIMIT 200`),
      query(`SELECT DISTINCT entity FROM audit_logs ORDER BY entity ASC LIMIT 100`),
    ]);
    res.json({ users, entities: entities.map((e) => e.entity) });
  } catch (err) {
    console.error('audit filters error:', err);
    res.status(500).json({ error: 'Lỗi lấy bộ lọc' });
  }
}

module.exports = { list, filters };
