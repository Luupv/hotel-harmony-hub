const { v4: uuidv4 } = require('uuid');
const { query } = require('../config/database');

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
    const motorbikes = await query(
      'SELECT * FROM motorbikes ORDER BY name ASC'
    );
    res.json(motorbikes);
  } catch (error) {
    console.error('Get motorbikes error:', error);
    res.status(500).json({ error: 'Lỗi lấy danh sách xe máy' });
  }
}

async function getAvailable(req, res) {
  try {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'Vui lòng cung cấp ngày bắt đầu và kết thúc' });
    }

    // Get motorbikes that are available and not rented during the period
    // Only exclude from active bookings (not cancelled or checked_out)
    const motorbikes = await query(
      `SELECT * FROM motorbikes
       WHERE status = 'available'
       AND id NOT IN (
         SELECT DISTINCT bm.motorbike_id 
         FROM booking_motorbikes bm
         INNER JOIN bookings b ON bm.booking_id = b.id
         WHERE bm.motorbike_id IS NOT NULL
         AND b.status NOT IN ('cancelled', 'checked_out')
         AND DATE(bm.start_date) < DATE(?)
         AND DATE(bm.end_date) > DATE(?)
       )
       ORDER BY name ASC`,
      [endDate, startDate]
    );

    res.json(motorbikes);
  } catch (error) {
    console.error('Get available motorbikes error:', error);
    res.status(500).json({ error: 'Lỗi lấy danh sách xe trống' });
  }
}

async function getById(req, res) {
  try {
    const { id } = req.params;
    const motorbikes = await query('SELECT * FROM motorbikes WHERE id = ?', [id]);
    
    if (motorbikes.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy xe máy' });
    }
    
    res.json(motorbikes[0]);
  } catch (error) {
    console.error('Get motorbike error:', error);
    res.status(500).json({ error: 'Lỗi lấy thông tin xe máy' });
  }
}

async function create(req, res) {
  try {
    const { name, licensePlate, pricePerDay, holidayPricePerDay, status, notes } = req.body;
    const id = uuidv4();

    await query(
      `INSERT INTO motorbikes (id, name, license_plate, price_per_day, holiday_price_per_day, status, notes) 
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, name, licensePlate || null, pricePerDay, holidayPricePerDay || pricePerDay, status || 'available', notes || null]
    );

    res.status(201).json({
      id,
      name,
      license_plate: licensePlate || null,
      price_per_day: pricePerDay,
      holiday_price_per_day: holidayPricePerDay || pricePerDay,
      status: status || 'available',
      notes: notes || null
    });
  } catch (error) {
    console.error('Create motorbike error:', error);
    res.status(500).json({ error: 'Lỗi tạo xe máy' });
  }
}

async function update(req, res) {
  try {
    const { id } = req.params;
    const { name, licensePlate, pricePerDay, holidayPricePerDay, status, notes } = req.body;

    const updates = [];
    const params = [];

    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (licensePlate !== undefined) {
      updates.push('license_plate = ?');
      params.push(licensePlate);
    }
    if (pricePerDay !== undefined) {
      updates.push('price_per_day = ?');
      params.push(pricePerDay);
    }
    if (holidayPricePerDay !== undefined) {
      updates.push('holiday_price_per_day = ?');
      params.push(holidayPricePerDay);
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
      `UPDATE motorbikes SET ${updates.join(', ')} WHERE id = ?`,
      params
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy xe máy' });
    }

    res.json({ message: 'Cập nhật thành công' });
  } catch (error) {
    console.error('Update motorbike error:', error);
    res.status(500).json({ error: 'Lỗi cập nhật xe máy' });
  }
}

async function deleteMotorbike(req, res) {
  try {
    const { id } = req.params;

    // Check if motorbike has active rentals
    const rentals = await query(
      `SELECT COUNT(*) as count FROM booking_motorbikes bm
       JOIN bookings b ON bm.booking_id = b.id
       WHERE bm.motorbike_id = ? AND b.status NOT IN ('cancelled', 'checked_out')`,
      [id]
    );
    
    if (rentals[0].count > 0) {
      return res.status(400).json({ error: 'Không thể xóa xe đang cho thuê' });
    }

    const result = await query('DELETE FROM motorbikes WHERE id = ?', [id]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy xe máy' });
    }

    res.json({ message: 'Xóa thành công' });
  } catch (error) {
    console.error('Delete motorbike error:', error);
    res.status(500).json({ error: 'Lỗi xóa xe máy' });
  }
}

// Check motorbike conflicts for a specific date range
// Returns conflicting bookings with guest name and dates
async function checkConflicts(req, res) {
  try {
    const { motorbikeId, startDate, endDate, excludeBookingId } = req.query;

    if (!motorbikeId || !startDate || !endDate) {
      return res.status(400).json({ error: 'Thiếu tham số: motorbikeId, startDate, endDate' });
    }

    let sql = `
      SELECT DISTINCT b.id, b.guest_name, bm.start_date, bm.end_date, m.name as motorbike_name
      FROM booking_motorbikes bm
      INNER JOIN bookings b ON bm.booking_id = b.id
      LEFT JOIN motorbikes m ON bm.motorbike_id = m.id
      WHERE bm.motorbike_id = ?
      AND b.status NOT IN ('cancelled', 'checked_out')
      AND DATE(bm.start_date) < DATE(?)
      AND DATE(bm.end_date) > DATE(?)
    `;
    const params = [motorbikeId, endDate, startDate];

    if (excludeBookingId) {
      sql += ' AND b.id != ?';
      params.push(excludeBookingId);
    }

    sql += ' ORDER BY bm.start_date ASC';

    const conflicts = await query(sql, params);

    res.json({
      hasConflict: conflicts.length > 0,
      conflicts: conflicts.map(c => ({
        bookingId: c.id,
        guestName: c.guest_name,
        startDate: formatDateString(c.start_date),
        endDate: formatDateString(c.end_date),
        motorbikeName: c.motorbike_name,
      }))
    });
  } catch (error) {
    console.error('Check motorbike conflicts error:', error);
    res.status(500).json({ error: 'Lỗi kiểm tra xung đột xe máy' });
  }
}

module.exports = {
  getAll,
  getAvailable,
  getById,
  create,
  update,
  delete: deleteMotorbike,
  checkConflicts
};
