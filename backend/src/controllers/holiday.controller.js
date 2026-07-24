const { v4: uuidv4 } = require('uuid');
const { query } = require('../config/database');

// === Room Holidays ===
async function getRoomHolidays(req, res) {
  try {
    const holidays = await query('SELECT * FROM holidays ORDER BY start_date ASC');
    res.json(holidays);
  } catch (error) {
    console.error('Get room holidays error:', error);
    res.status(500).json({ error: 'Lỗi lấy danh sách ngày lễ phòng' });
  }
}

async function createRoomHoliday(req, res) {
  try {
    const { name, startDate, endDate, roomPriceMultiplier } = req.body;
    const id = uuidv4();

    await query(
      'INSERT INTO holidays (id, name, start_date, end_date, room_price_multiplier) VALUES (?, ?, ?, ?, ?)',
      [id, name, startDate, endDate, roomPriceMultiplier || 1.5]
    );

    res.status(201).json({
      id,
      name,
      start_date: startDate,
      end_date: endDate,
      room_price_multiplier: roomPriceMultiplier || 1.5
    });
  } catch (error) {
    console.error('Create room holiday error:', error);
    res.status(500).json({ error: 'Lỗi tạo ngày lễ phòng' });
  }
}

async function updateRoomHoliday(req, res) {
  try {
    const { id } = req.params;
    const { name, startDate, endDate, roomPriceMultiplier } = req.body;

    const updates = [];
    const params = [];

    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (startDate !== undefined) {
      updates.push('start_date = ?');
      params.push(startDate);
    }
    if (endDate !== undefined) {
      updates.push('end_date = ?');
      params.push(endDate);
    }
    if (roomPriceMultiplier !== undefined) {
      updates.push('room_price_multiplier = ?');
      params.push(roomPriceMultiplier);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'Không có dữ liệu cập nhật' });
    }

    params.push(id);
    const result = await query(
      `UPDATE holidays SET ${updates.join(', ')} WHERE id = ?`,
      params
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy ngày lễ' });
    }

    res.json({ message: 'Cập nhật thành công' });
  } catch (error) {
    console.error('Update room holiday error:', error);
    res.status(500).json({ error: 'Lỗi cập nhật ngày lễ phòng' });
  }
}

async function deleteRoomHoliday(req, res) {
  try {
    const { id } = req.params;
    const result = await query('DELETE FROM holidays WHERE id = ?', [id]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy ngày lễ' });
    }

    res.json({ message: 'Xóa thành công' });
  } catch (error) {
    console.error('Delete room holiday error:', error);
    res.status(500).json({ error: 'Lỗi xóa ngày lễ phòng' });
  }
}

// === Motorbike Holidays ===
async function getMotorbikeHolidays(req, res) {
  try {
    const holidays = await query('SELECT * FROM motorbike_holidays ORDER BY start_date ASC');
    res.json(holidays);
  } catch (error) {
    console.error('Get motorbike holidays error:', error);
    res.status(500).json({ error: 'Lỗi lấy danh sách ngày lễ xe' });
  }
}

async function createMotorbikeHoliday(req, res) {
  try {
    const { name, startDate, endDate } = req.body;
    const id = uuidv4();

    await query(
      'INSERT INTO motorbike_holidays (id, name, start_date, end_date) VALUES (?, ?, ?, ?)',
      [id, name, startDate, endDate]
    );

    res.status(201).json({
      id,
      name,
      start_date: startDate,
      end_date: endDate
    });
  } catch (error) {
    console.error('Create motorbike holiday error:', error);
    res.status(500).json({ error: 'Lỗi tạo ngày lễ xe' });
  }
}

async function updateMotorbikeHoliday(req, res) {
  try {
    const { id } = req.params;
    const { name, startDate, endDate } = req.body;

    const updates = [];
    const params = [];

    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (startDate !== undefined) {
      updates.push('start_date = ?');
      params.push(startDate);
    }
    if (endDate !== undefined) {
      updates.push('end_date = ?');
      params.push(endDate);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'Không có dữ liệu cập nhật' });
    }

    params.push(id);
    const result = await query(
      `UPDATE motorbike_holidays SET ${updates.join(', ')} WHERE id = ?`,
      params
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy ngày lễ' });
    }

    res.json({ message: 'Cập nhật thành công' });
  } catch (error) {
    console.error('Update motorbike holiday error:', error);
    res.status(500).json({ error: 'Lỗi cập nhật ngày lễ xe' });
  }
}

async function deleteMotorbikeHoliday(req, res) {
  try {
    const { id } = req.params;
    const result = await query('DELETE FROM motorbike_holidays WHERE id = ?', [id]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy ngày lễ' });
    }

    res.json({ message: 'Xóa thành công' });
  } catch (error) {
    console.error('Delete motorbike holiday error:', error);
    res.status(500).json({ error: 'Lỗi xóa ngày lễ xe' });
  }
}

module.exports = {
  getRoomHolidays,
  createRoomHoliday,
  updateRoomHoliday,
  deleteRoomHoliday,
  getMotorbikeHolidays,
  createMotorbikeHoliday,
  updateMotorbikeHoliday,
  deleteMotorbikeHoliday
};
