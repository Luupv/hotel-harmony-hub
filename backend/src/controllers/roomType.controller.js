const { v4: uuidv4 } = require('uuid');
const { query } = require('../config/database');
const { triggerCalendarBackup } = require('./googleSheets.controller');

async function getAll(req, res) {
  try {
    const roomTypes = await query(
      'SELECT * FROM room_types ORDER BY name ASC'
    );
    res.json(roomTypes);
  } catch (error) {
    console.error('Get room types error:', error);
    res.status(500).json({ error: 'Lỗi lấy danh sách loại phòng' });
  }
}

async function getById(req, res) {
  try {
    const { id } = req.params;
    const roomTypes = await query('SELECT * FROM room_types WHERE id = ?', [id]);
    
    if (roomTypes.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy loại phòng' });
    }
    
    res.json(roomTypes[0]);
  } catch (error) {
    console.error('Get room type error:', error);
    res.status(500).json({ error: 'Lỗi lấy thông tin loại phòng' });
  }
}

async function create(req, res) {
  try {
    const { name, basePrice, description } = req.body;
    const id = uuidv4();

    await query(
      'INSERT INTO room_types (id, name, base_price, description) VALUES (?, ?, ?, ?)',
      [id, name, basePrice, description || null]
    );

    triggerCalendarBackup();
    res.status(201).json({
      id,
      name,
      base_price: basePrice,
      description: description || null
    });
  } catch (error) {
    console.error('Create room type error:', error);
    res.status(500).json({ error: 'Lỗi tạo loại phòng' });
  }
}

async function update(req, res) {
  try {
    const { id } = req.params;
    const { name, basePrice, description } = req.body;

    const updates = [];
    const params = [];

    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (basePrice !== undefined) {
      updates.push('base_price = ?');
      params.push(basePrice);
    }
    if (description !== undefined) {
      updates.push('description = ?');
      params.push(description);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'Không có dữ liệu cập nhật' });
    }

    params.push(id);
    const result = await query(
      `UPDATE room_types SET ${updates.join(', ')} WHERE id = ?`,
      params
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy loại phòng' });
    }

    triggerCalendarBackup();
    res.json({ message: 'Cập nhật thành công' });
  } catch (error) {
    console.error('Update room type error:', error);
    res.status(500).json({ error: 'Lỗi cập nhật loại phòng' });
  }
}

async function deleteRoomType(req, res) {
  try {
    const { id } = req.params;

    // Check if room type is in use
    const rooms = await query('SELECT COUNT(*) as count FROM rooms WHERE room_type_id = ?', [id]);
    if (rooms[0].count > 0) {
      return res.status(400).json({ error: 'Không thể xóa loại phòng đang được sử dụng' });
    }

    const result = await query('DELETE FROM room_types WHERE id = ?', [id]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy loại phòng' });
    }

    triggerCalendarBackup();
    res.json({ message: 'Xóa thành công' });
  } catch (error) {
    console.error('Delete room type error:', error);
    res.status(500).json({ error: 'Lỗi xóa loại phòng' });
  }
}

module.exports = {
  getAll,
  getById,
  create,
  update,
  delete: deleteRoomType
};
