const { v4: uuidv4 } = require('uuid');
const { query } = require('../config/database');

// GET /api/price-presets
exports.getAll = async (req, res) => {
  try {
    const { type } = req.query;
    
    let sql = 'SELECT * FROM price_presets';
    const params = [];
    
    if (type) {
      sql += ' WHERE type = ?';
      params.push(type);
    }
    
    sql += ' ORDER BY type, sort_order, name';
    
    const rows = await query(sql, params);
    
    // Convert MySQL fields to expected format
    const presets = rows.map(row => ({
      id: row.id,
      name: row.name,
      type: row.type,
      price: parseFloat(row.price),
      is_default: Boolean(row.is_default),
      sort_order: row.sort_order,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));
    
    res.json(presets);
  } catch (error) {
    console.error('Error fetching price presets:', error);
    res.status(500).json({ error: 'Lỗi khi tải danh sách giá' });
  }
};

// GET /api/price-presets/:id
exports.getById = async (req, res) => {
  try {
    const { id } = req.params;
    
    const rows = await query(
      'SELECT * FROM price_presets WHERE id = ?',
      [id]
    );
    
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy mức giá' });
    }
    
    const row = rows[0];
    res.json({
      id: row.id,
      name: row.name,
      type: row.type,
      price: parseFloat(row.price),
      is_default: Boolean(row.is_default),
      sort_order: row.sort_order,
      created_at: row.created_at,
      updated_at: row.updated_at,
    });
  } catch (error) {
    console.error('Error fetching price preset:', error);
    res.status(500).json({ error: 'Lỗi khi tải mức giá' });
  }
};

// POST /api/price-presets
exports.create = async (req, res) => {
  try {
    const { name, type, price, is_default = false, sort_order = 0 } = req.body;
    const id = uuidv4();
    
    // If this is set as default, unset other defaults of the same type
    if (is_default) {
      await query(
        'UPDATE price_presets SET is_default = 0 WHERE type = ?',
        [type]
      );
    }
    
    await query(
      `INSERT INTO price_presets (id, name, type, price, is_default, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, name, type, price, is_default ? 1 : 0, sort_order]
    );
    
    const rows = await query(
      'SELECT * FROM price_presets WHERE id = ?',
      [id]
    );
    
    const row = rows[0];
    res.status(201).json({
      id: row.id,
      name: row.name,
      type: row.type,
      price: parseFloat(row.price),
      is_default: Boolean(row.is_default),
      sort_order: row.sort_order,
      created_at: row.created_at,
      updated_at: row.updated_at,
    });
  } catch (error) {
    console.error('Error creating price preset:', error);
    res.status(500).json({ error: 'Lỗi khi tạo mức giá' });
  }
};

// PUT /api/price-presets/:id
exports.update = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, price, is_default, sort_order } = req.body;
    
    // Check if preset exists
    const existing = await query(
      'SELECT * FROM price_presets WHERE id = ?',
      [id]
    );
    
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy mức giá' });
    }
    
    const preset = existing[0];
    
    // If setting as default, unset other defaults of the same type
    if (is_default === true) {
      await query(
        'UPDATE price_presets SET is_default = 0 WHERE type = ? AND id != ?',
        [preset.type, id]
      );
    }
    
    // Build update query dynamically
    const updates = [];
    const params = [];
    
    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (price !== undefined) {
      updates.push('price = ?');
      params.push(price);
    }
    if (is_default !== undefined) {
      updates.push('is_default = ?');
      params.push(is_default ? 1 : 0);
    }
    if (sort_order !== undefined) {
      updates.push('sort_order = ?');
      params.push(sort_order);
    }
    
    if (updates.length > 0) {
      updates.push('updated_at = NOW()');
      params.push(id);
      
      await query(
        `UPDATE price_presets SET ${updates.join(', ')} WHERE id = ?`,
        params
      );
    }
    
    const rows = await query(
      'SELECT * FROM price_presets WHERE id = ?',
      [id]
    );
    
    const row = rows[0];
    res.json({
      id: row.id,
      name: row.name,
      type: row.type,
      price: parseFloat(row.price),
      is_default: Boolean(row.is_default),
      sort_order: row.sort_order,
      created_at: row.created_at,
      updated_at: row.updated_at,
    });
  } catch (error) {
    console.error('Error updating price preset:', error);
    res.status(500).json({ error: 'Lỗi khi cập nhật mức giá' });
  }
};

// DELETE /api/price-presets/:id
exports.delete = async (req, res) => {
  try {
    const { id } = req.params;
    
    const existing = await query(
      'SELECT * FROM price_presets WHERE id = ?',
      [id]
    );
    
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy mức giá' });
    }
    
    await query('DELETE FROM price_presets WHERE id = ?', [id]);
    
    res.status(204).send();
  } catch (error) {
    console.error('Error deleting price preset:', error);
    res.status(500).json({ error: 'Lỗi khi xóa mức giá' });
  }
};
