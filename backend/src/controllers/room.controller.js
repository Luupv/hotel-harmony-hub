const { v4: uuidv4 } = require('uuid');
const { query } = require('../config/database');
const { triggerCalendarBackup } = require('./googleSheets.controller');

// Helper to format date as YYYY-MM-DD string (local timezone)
function formatDateString(date) {
  if (!date) return null;
  if (typeof date === 'string') {
    if (/^\d{4}-\d{2}-\d{2}/.test(date)) {
      return date.substring(0, 10);
    }
    return date;
  }
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function getAll(req, res) {
  try {
    const rooms = await query(
      `SELECT r.*, rt.name as room_type_name, rt.base_price
       FROM rooms r
       LEFT JOIN room_types rt ON r.room_type_id = rt.id
       ORDER BY r.room_number ASC`
    );
    res.json(rooms);
  } catch (error) {
    console.error('Get rooms error:', error);
    res.status(500).json({ error: 'Lỗi lấy danh sách phòng' });
  }
}

async function getAvailable(req, res) {
  try {
    const { checkIn, checkOut, checkInTime = '14:00', checkOutTime = '11:00' } = req.query;

    if (!checkIn || !checkOut) {
      return res.status(400).json({ error: 'Vui lòng cung cấp ngày nhận và trả phòng' });
    }

    // Get rooms that are available and not booked during the period
    // Check both main bookings.room_id AND booking_rooms table
    // Overlap condition: existing.check_in < new.check_out AND existing.check_out > new.check_in
    const rooms = await query(
      `SELECT r.*, rt.name as room_type_name, rt.base_price
       FROM rooms r
       LEFT JOIN room_types rt ON r.room_type_id = rt.id
       WHERE r.status = 'available'
       AND r.id NOT IN (
         -- Main room in bookings
         SELECT DISTINCT room_id 
         FROM bookings 
         WHERE room_id IS NOT NULL
         AND status NOT IN ('cancelled', 'checked_out')
           AND CONCAT(DATE(check_in_date), ' ', COALESCE(check_in_time, '14:00:00')) < CONCAT(DATE(?), ' ', ?)
           AND CONCAT(DATE(check_out_date), ' ', COALESCE(check_out_time, '11:00:00')) > CONCAT(DATE(?), ' ', ?)
       )
       AND r.id NOT IN (
         -- Additional rooms in booking_rooms
         SELECT DISTINCT br.room_id 
         FROM booking_rooms br
         INNER JOIN bookings b ON br.booking_id = b.id
         WHERE b.status NOT IN ('cancelled', 'checked_out')
           AND CONCAT(DATE(b.check_in_date), ' ', COALESCE(b.check_in_time, '14:00:00')) < CONCAT(DATE(?), ' ', ?)
           AND CONCAT(DATE(b.check_out_date), ' ', COALESCE(b.check_out_time, '11:00:00')) > CONCAT(DATE(?), ' ', ?)
       )
       AND r.id NOT IN (
         -- External bookings from OTA iCal
         SELECT DISTINCT room_id
         FROM external_bookings
         WHERE DATE(check_in_date) < DATE(?)
         AND DATE(check_out_date) > DATE(?)
       )
       ORDER BY r.room_number ASC`,
       [checkOut, checkOutTime, checkIn, checkInTime, checkOut, checkOutTime, checkIn, checkInTime, checkOut, checkIn]
    );

    res.json(rooms);
  } catch (error) {
    console.error('Get available rooms error:', error);
    res.status(500).json({ error: 'Lỗi lấy danh sách phòng trống' });
  }
}

async function getById(req, res) {
  try {
    const { id } = req.params;
    const rooms = await query(
      `SELECT r.*, rt.name as room_type_name, rt.base_price
       FROM rooms r
       LEFT JOIN room_types rt ON r.room_type_id = rt.id
       WHERE r.id = ?`,
      [id]
    );
    
    if (rooms.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy phòng' });
    }
    
    res.json(rooms[0]);
  } catch (error) {
    console.error('Get room error:', error);
    res.status(500).json({ error: 'Lỗi lấy thông tin phòng' });
  }
}

async function create(req, res) {
  try {
    const { roomNumber, roomTypeId, status, notes } = req.body;
    const id = uuidv4();

    await query(
      'INSERT INTO rooms (id, room_number, room_type_id, status, notes) VALUES (?, ?, ?, ?, ?)',
      [id, roomNumber, roomTypeId || null, status || 'available', notes || null]
    );

    triggerCalendarBackup();
    res.status(201).json({
      id,
      room_number: roomNumber,
      room_type_id: roomTypeId || null,
      status: status || 'available',
      notes: notes || null
    });
  } catch (error) {
    console.error('Create room error:', error);
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: 'Số phòng đã tồn tại' });
    }
    res.status(500).json({ error: 'Lỗi tạo phòng' });
  }
}

async function update(req, res) {
  try {
    const { id } = req.params;
    const { roomNumber, roomTypeId, status, notes } = req.body;

    const updates = [];
    const params = [];

    if (roomNumber !== undefined) {
      updates.push('room_number = ?');
      params.push(roomNumber);
    }
    if (roomTypeId !== undefined) {
      updates.push('room_type_id = ?');
      params.push(roomTypeId);
    }
    if (status !== undefined) {
      updates.push('status = ?');
      params.push(status);
    }
    if (notes !== undefined) {
      updates.push('notes = ?');
      params.push(notes);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'Không có dữ liệu cập nhật' });
    }

    params.push(id);
    const result = await query(
      `UPDATE rooms SET ${updates.join(', ')} WHERE id = ?`,
      params
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy phòng' });
    }

    triggerCalendarBackup();
    res.json({ message: 'Cập nhật thành công' });
  } catch (error) {
    console.error('Update room error:', error);
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: 'Số phòng đã tồn tại' });
    }
    res.status(500).json({ error: 'Lỗi cập nhật phòng' });
  }
}

async function deleteRoom(req, res) {
  try {
    const { id } = req.params;

    // Check if room has active bookings
    const bookings = await query(
      `SELECT COUNT(*) as count FROM bookings 
       WHERE room_id = ? AND status NOT IN ('cancelled', 'checked_out')`,
      [id]
    );
    
    if (bookings[0].count > 0) {
      return res.status(400).json({ error: 'Không thể xóa phòng đang có booking' });
    }

    const result = await query('DELETE FROM rooms WHERE id = ?', [id]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy phòng' });
    }

    triggerCalendarBackup();
    res.json({ message: 'Xóa thành công' });
  } catch (error) {
    console.error('Delete room error:', error);
    res.status(500).json({ error: 'Lỗi xóa phòng' });
  }
}

// Check room conflicts for a specific date range
// Returns conflicting bookings with guest name and dates
async function checkConflicts(req, res) {
  try {
    const { roomId, checkIn, checkOut, excludeBookingId, checkInTime = '14:00', checkOutTime = '11:00' } = req.query;

    if (!roomId || !checkIn || !checkOut) {
      return res.status(400).json({ error: 'Thiếu tham số: roomId, checkIn, checkOut' });
    }

    let sql = `
      SELECT DISTINCT b.id, b.guest_name, b.check_in_date, b.check_out_date, r.room_number,
             'main' as room_type
      FROM bookings b
      LEFT JOIN rooms r ON b.room_id = r.id
      WHERE b.room_id = ?
      AND b.status NOT IN ('cancelled', 'checked_out')
       AND CONCAT(DATE(b.check_in_date), ' ', COALESCE(b.check_in_time, '14:00:00')) < CONCAT(DATE(?), ' ', ?)
       AND CONCAT(DATE(b.check_out_date), ' ', COALESCE(b.check_out_time, '11:00:00')) > CONCAT(DATE(?), ' ', ?)
    `;
    const params = [roomId, checkOut, checkOutTime, checkIn, checkInTime];

    if (excludeBookingId) {
      sql += ' AND b.id != ?';
      params.push(excludeBookingId);
    }

    sql += `
      UNION
      SELECT DISTINCT b.id, b.guest_name, b.check_in_date, b.check_out_date, r.room_number,
             'additional' as room_type
      FROM booking_rooms br
      INNER JOIN bookings b ON br.booking_id = b.id
      LEFT JOIN rooms r ON br.room_id = r.id
      WHERE br.room_id = ?
      AND b.status NOT IN ('cancelled', 'checked_out')
       AND CONCAT(DATE(b.check_in_date), ' ', COALESCE(b.check_in_time, '14:00:00')) < CONCAT(DATE(?), ' ', ?)
       AND CONCAT(DATE(b.check_out_date), ' ', COALESCE(b.check_out_time, '11:00:00')) > CONCAT(DATE(?), ' ', ?)
    `;
    params.push(roomId, checkOut, checkOutTime, checkIn, checkInTime);

    if (excludeBookingId) {
      sql += ' AND b.id != ?';
      params.push(excludeBookingId);
    }

    // Include external OTA blocks (iCal) — no exclude-by-booking here
    sql += `
      UNION
      SELECT DISTINCT eb.id, COALESCE(eb.summary, eb.source_name, 'OTA') as guest_name,
             eb.check_in_date, eb.check_out_date, r.room_number,
             'external' as room_type
      FROM external_bookings eb
      LEFT JOIN rooms r ON eb.room_id = r.id
      WHERE eb.room_id = ?
      AND DATE(eb.check_in_date) < DATE(?)
      AND DATE(eb.check_out_date) > DATE(?)
    `;
    params.push(roomId, checkOut, checkIn);

    sql += ' ORDER BY check_in_date ASC';

    const conflicts = await query(sql, params);

    res.json({
      hasConflict: conflicts.length > 0,
      conflicts: conflicts.map(c => ({
        bookingId: c.id,
        guestName: c.guest_name,
        checkInDate: formatDateString(c.check_in_date),
        checkOutDate: formatDateString(c.check_out_date),
        roomNumber: c.room_number,
      }))
    });
  } catch (error) {
    console.error('Check room conflicts error:', error);
    res.status(500).json({ error: 'Lỗi kiểm tra xung đột phòng' });
  }
}

module.exports = {
  getAll,
  getAvailable,
  getById,
  create,
  update,
  delete: deleteRoom,
  checkConflicts
};
