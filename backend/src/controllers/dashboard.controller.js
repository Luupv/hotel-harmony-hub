const { query } = require('../config/database');

// Bug #1 fix: "today" phải theo giờ Việt Nam (UTC+7), không phụ thuộc TZ của server (thường UTC trên VM/container).
function getVietnamToday() {
  const now = new Date();
  const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return vn.toISOString().substring(0, 10);
}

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


// Helper to format booking dates for response
function formatBookingDates(booking) {
  if (!booking) return booking;
  return {
    ...booking,
    check_in_date: formatDateString(booking.check_in_date),
    check_out_date: formatDateString(booking.check_out_date),
  };
}

async function getStats(req, res) {
  try {
    const today = getVietnamToday();
    const now = new Date();
    const monthStartStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;

    // Chạy song song toàn bộ 7 query độc lập (~6-8x nhanh hơn so với await tuần tự)
    const [
      roomStats,
      bookedRooms,
      motorbikeStats,
      rentedMotorbikes,
      pendingBookings,
      activeBookings,
      todayActivity,
      monthRevenue,
    ] = await Promise.all([
      query(`
        SELECT COUNT(*) as total,
               SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) as not_maintenance
        FROM rooms
      `),
      query(`
        SELECT COUNT(DISTINCT room_id) as count
        FROM bookings
        WHERE room_id IS NOT NULL
          AND status IN ('pending', 'checked_in')
          AND check_in_date <= ?
          AND check_out_date > ?
      `, [today, today]),
      query(`
        SELECT COUNT(*) as total,
               SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) as not_maintenance
        FROM motorbikes
      `),
      query(`
        SELECT COUNT(DISTINCT bm.motorbike_id) as count
        FROM booking_motorbikes bm
        JOIN bookings b ON bm.booking_id = b.id
        WHERE bm.motorbike_id IS NOT NULL
          AND b.status IN ('pending', 'checked_in')
          AND bm.start_date <= ?
          AND bm.end_date > ?
      `, [today, today]),
      query(`SELECT COUNT(*) as count FROM bookings WHERE status = 'pending'`),
      query(`SELECT COUNT(*) as count FROM bookings WHERE status = 'checked_in'`),
      query(`
        SELECT
          SUM(CASE WHEN check_in_date = ? AND status = 'pending' THEN 1 ELSE 0 END) as check_ins,
          SUM(CASE WHEN check_out_date = ? AND status = 'checked_in' THEN 1 ELSE 0 END) as check_outs
        FROM bookings
      `, [today, today]),
      query(`
        SELECT COALESCE(SUM(total_amount), 0) as total
        FROM bookings
        WHERE status = 'checked_out' AND check_out_date >= ?
      `, [monthStartStr]),
    ]);

    const totalRooms = roomStats[0].total;
    const availableRooms = Math.max(0, Number(roomStats[0].not_maintenance) - Number(bookedRooms[0].count));
    const totalMotorbikes = motorbikeStats[0].total;
    const availableMotorbikes = Math.max(0, Number(motorbikeStats[0].not_maintenance) - Number(rentedMotorbikes[0].count));


    res.json({
      rooms: {
        total: totalRooms,
        available: availableRooms
      },
      motorbikes: {
        total: totalMotorbikes,
        available: availableMotorbikes
      },
      pendingBookings: pendingBookings[0].count, // Chờ nhận phòng
      activeBookings: activeBookings[0].count, // Đang ở
      today: {
        checkIns: Number(todayActivity[0].check_ins),
        checkOuts: Number(todayActivity[0].check_outs)
      },
      monthRevenue: Number(monthRevenue[0].total)
    });
  } catch (error) {
    console.error('Get stats error:', error);
    res.status(500).json({ error: 'Lỗi lấy thống kê' });
  }
}

async function getTodayActivity(req, res) {
  try {
    const today = getVietnamToday();

    const [checkIns, checkOuts] = await Promise.all([
      query(`
        SELECT b.*, r.room_number
        FROM bookings b
        LEFT JOIN rooms r ON b.room_id = r.id
        WHERE b.check_in_date = ? AND b.status = 'pending'
        ORDER BY b.check_in_time ASC
      `, [today]),
      query(`
        SELECT b.*, r.room_number
        FROM bookings b
        LEFT JOIN rooms r ON b.room_id = r.id
        WHERE b.check_out_date = ? AND b.status = 'checked_in'
        ORDER BY b.check_out_time ASC
      `, [today]),
    ]);

    res.json({
      checkIns: checkIns.map(formatBookingDates),
      checkOuts: checkOuts.map(formatBookingDates)
    });
  } catch (error) {
    console.error('Get today activity error:', error);
    res.status(500).json({ error: 'Lỗi lấy hoạt động hôm nay' });
  }
}

async function getCalendarData(req, res) {
  try {
    const { month } = req.query; // Format: YYYY-MM

    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: 'Tháng không hợp lệ (format: YYYY-MM)' });
    }

    const startDate = `${month}-01`;
    const year = parseInt(month.split('-')[0]);
    const monthNum = parseInt(month.split('-')[1]);
    const lastDay = new Date(year, monthNum, 0).getDate();
    const endDate = `${month}-${String(lastDay).padStart(2, '0')}`;

    // Chạy song song bookings + rooms.
    // Bỏ DATE() wrap trên cột — cho phép MySQL dùng index range scan.
    const [bookings, rooms] = await Promise.all([
      query(`
        SELECT b.id, b.room_id, b.guest_name, b.check_in_date, b.check_out_date,
               b.check_in_time, b.check_out_time, b.status,
               b.notes, b.room_locked, b.linked_booking_id,
               r.room_number
        FROM bookings b
        LEFT JOIN rooms r ON b.room_id = r.id
         WHERE b.check_out_date >= DATE_SUB(?, INTERVAL 1 DAY)
           AND b.check_in_date <= DATE_ADD(?, INTERVAL 1 DAY)
          AND b.status != 'cancelled'
        ORDER BY b.check_in_date ASC
      `, [startDate, endDate]),
      query('SELECT id, room_number FROM rooms ORDER BY room_number ASC'),
    ]);

    // Get additional rooms from booking_rooms table
    let bookingRooms = [];
    if (bookings.length > 0) {
      const bookingIds = bookings.map(b => b.id);
      const placeholders = bookingIds.map(() => '?').join(',');
      bookingRooms = await query(`
        SELECT br.booking_id, br.room_id, r.room_number
        FROM booking_rooms br
        LEFT JOIN rooms r ON br.room_id = r.id
        WHERE br.booking_id IN (${placeholders})
      `, bookingIds);
    }

    // Get external OTA bookings (iCal) in the month — hiển thị phòng bị chặn từ OTA
    const externalBookings = await query(`
      SELECT eb.id, eb.room_id, eb.check_in_date, eb.check_out_date,
             eb.source_name, eb.summary, eb.booking_id,
             r.room_number
      FROM external_bookings eb
      LEFT JOIN rooms r ON eb.room_id = r.id
       WHERE eb.check_out_date >= DATE_SUB(?, INTERVAL 1 DAY)
         AND eb.check_in_date <= DATE_ADD(?, INTERVAL 1 DAY)
    `, [startDate, endDate]);

    res.json({
      bookings: bookings.map(formatBookingDates),
      bookingRooms,
      externalBookings: externalBookings.map(formatBookingDates),
      rooms
    });

  } catch (error) {
    console.error('Get calendar data error:', error);
    res.status(500).json({ error: 'Lỗi lấy dữ liệu lịch' });
  }
}


// Trả về danh sách xe máy đang / sắp thuê trong 1 query — tránh N+1 từ MotorbikeDemandCard
async function getMotorbikeDemand(req, res) {
  try {
    const today = getVietnamToday();
    const rows = await query(`
      SELECT bm.motorbike_id, bm.booking_id,
             bm.start_date, bm.end_date,
             m.name AS motorbike_name, m.license_plate,
             b.guest_name, r.room_number
      FROM booking_motorbikes bm
      INNER JOIN bookings b ON b.id = bm.booking_id
      LEFT JOIN motorbikes m ON m.id = bm.motorbike_id
      LEFT JOIN rooms r ON r.id = b.room_id
      WHERE b.status IN ('pending', 'checked_in')
        AND bm.motorbike_id IS NOT NULL
        AND bm.end_date > ?
      ORDER BY bm.start_date ASC
    `, [today]);

    res.json(rows.map(r => ({
      ...r,
      start_date: formatDateString(r.start_date),
      end_date: formatDateString(r.end_date),
    })));
  } catch (error) {
    console.error('Get motorbike demand error:', error);
    res.status(500).json({ error: 'Lỗi lấy nhu cầu xe máy' });
  }
}

module.exports = {
  getStats,
  getTodayActivity,
  getCalendarData,
  getMotorbikeDemand,
};

