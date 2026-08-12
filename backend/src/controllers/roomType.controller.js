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

/**
 * GET /api/room-types/availability?date=YYYY-MM-DD
 * Trả về từng hạng phòng: danh sách phòng, phòng nào đã kín trong đêm đó,
 * và số phòng còn trống.
 */
async function getAvailability(req, res) {
  try {
    const date = (req.query.date || '').slice(0, 10) ||
      new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

    const [types, rooms, occupied] = await Promise.all([
      query('SELECT id, name, base_price, description FROM room_types ORDER BY name ASC'),
      query(
        `SELECT id, room_number, room_type_id, status FROM rooms ORDER BY room_number ASC`
      ),
      query(
        `SELECT DISTINCT room_id FROM (
           SELECT room_id FROM bookings
            WHERE room_id IS NOT NULL
              AND status NOT IN ('cancelled', 'checked_out')
              AND DATE(check_in_date) <= DATE(?) AND DATE(check_out_date) > DATE(?)
           UNION ALL
           SELECT br.room_id FROM booking_rooms br
             INNER JOIN bookings b ON br.booking_id = b.id
            WHERE b.status NOT IN ('cancelled', 'checked_out')
              AND DATE(b.check_in_date) <= DATE(?) AND DATE(b.check_out_date) > DATE(?)
           UNION ALL
           SELECT room_id FROM external_bookings
            WHERE DATE(check_in_date) <= DATE(?) AND DATE(check_out_date) > DATE(?)
         ) t WHERE room_id IS NOT NULL`,
        [date, date, date, date, date, date]
      ),
    ]);

    const busy = new Set(occupied.map((r) => String(r.room_id)));

    const buildRooms = (list) =>
      list.map((r) => ({
        id: r.id,
        room_number: r.room_number,
        status: r.status,
        occupied: busy.has(String(r.id)),
      }));

    const result = types.map((t) => {
      const list = buildRooms(rooms.filter((r) => String(r.room_type_id) === String(t.id)));
      const maintenance = list.filter((r) => r.status === 'maintenance').length;
      const occupiedCount = list.filter((r) => r.status !== 'maintenance' && r.occupied).length;
      return {
        ...t,
        rooms: list,
        total: list.length,
        maintenance,
        occupied: occupiedCount,
        available: list.length - maintenance - occupiedCount,
      };
    });

    const unassigned = buildRooms(rooms.filter((r) => !r.room_type_id));
    if (unassigned.length) {
      const maintenance = unassigned.filter((r) => r.status === 'maintenance').length;
      const occupiedCount = unassigned.filter((r) => r.status !== 'maintenance' && r.occupied).length;
      result.push({
        id: 'unassigned',
        name: 'Chưa gán hạng phòng',
        base_price: 0,
        description: null,
        rooms: unassigned,
        total: unassigned.length,
        maintenance,
        occupied: occupiedCount,
        available: unassigned.length - maintenance - occupiedCount,
      });
    }

    res.json({ date, roomTypes: result });
  } catch (error) {
    console.error('Get room type availability error:', error);
    res.status(500).json({ error: 'Lỗi lấy tình trạng hạng phòng' });
  }
}

/**
 * GET /api/room-types/availability-range?start=YYYY-MM-DD&days=30
 * Trả về lịch phòng trống theo từng ngày cho mỗi hạng phòng.
 */
async function getAvailabilityRange(req, res) {
  try {
    const todayVN = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    const start = (req.query.start || '').slice(0, 10) || todayVN;
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 90);

    const dates = [];
    for (let i = 0; i < days; i++) {
      const d = new Date(`${start}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + i);
      dates.push(d.toISOString().slice(0, 10));
    }
    const end = dates[dates.length - 1];

    const [types, rooms, occupied] = await Promise.all([
      query('SELECT id, name, base_price, description FROM room_types ORDER BY name ASC'),
      query('SELECT id, room_number, room_type_id, status FROM rooms ORDER BY room_number ASC'),
      query(
        `SELECT room_id, DATE_FORMAT(check_in_date, '%Y-%m-%d') AS ci,
                DATE_FORMAT(check_out_date, '%Y-%m-%d') AS co FROM (
           SELECT room_id, check_in_date, check_out_date FROM bookings
            WHERE room_id IS NOT NULL
              AND status NOT IN ('cancelled', 'checked_out')
              AND DATE(check_in_date) <= DATE(?) AND DATE(check_out_date) > DATE(?)
           UNION ALL
           SELECT br.room_id, b.check_in_date, b.check_out_date FROM booking_rooms br
             INNER JOIN bookings b ON br.booking_id = b.id
            WHERE b.status NOT IN ('cancelled', 'checked_out')
              AND DATE(b.check_in_date) <= DATE(?) AND DATE(b.check_out_date) > DATE(?)
           UNION ALL
           SELECT room_id, check_in_date, check_out_date FROM external_bookings
            WHERE DATE(check_in_date) <= DATE(?) AND DATE(check_out_date) > DATE(?)
         ) t WHERE room_id IS NOT NULL`,
        [end, start, end, start, end, start]
      ),
    ]);

    // Map: date -> Set(room_id)
    const busyByDate = new Map(dates.map((d) => [d, new Set()]));
    for (const row of occupied) {
      for (const d of dates) {
        if (row.ci <= d && row.co > d) busyByDate.get(d).add(String(row.room_id));
      }
    }

    const groups = types.map((t) => ({
      type: t,
      rooms: rooms.filter((r) => String(r.room_type_id) === String(t.id)),
    }));
    const unassigned = rooms.filter((r) => !r.room_type_id);
    if (unassigned.length) {
      groups.push({
        type: { id: 'unassigned', name: 'Chưa gán hạng phòng', base_price: 0, description: null },
        rooms: unassigned,
      });
    }

    const roomTypes = groups.map((g) => {
      const maintenance = g.rooms.filter((r) => r.status === 'maintenance').length;
      const usable = g.rooms.filter((r) => r.status !== 'maintenance');
      return {
        ...g.type,
        total: g.rooms.length,
        maintenance,
        days: dates.map((d) => {
          const busy = busyByDate.get(d);
          const occupiedCount = usable.filter((r) => busy.has(String(r.id))).length;
          return {
            date: d,
            occupied: occupiedCount,
            available: usable.length - occupiedCount,
            rooms: usable
              .filter((r) => !busy.has(String(r.id)))
              .map((r) => r.room_number),
          };
        }),
      };
    });

    res.json({ start, end, dates, roomTypes });
  } catch (error) {
    console.error('Get room type availability range error:', error);
    res.status(500).json({ error: 'Lỗi lấy lịch phòng trống' });
  }
}

module.exports = {
  getAll,
  getById,
  getAvailability,
  getAvailabilityRange,
  create,
  update,
  delete: deleteRoomType
};
