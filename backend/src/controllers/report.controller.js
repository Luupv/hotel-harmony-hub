const { query } = require('../config/database');

/**
 * Revenue report
 * Ghi nhận doanh thu theo dòng tiền thực:
 *  - Tiền cọc (deposit) tính vào NGÀY TẠO BOOKING (created_at)
 *  - Phần còn lại (total_amount - deposit) tính vào NGÀY CHECK-OUT (chỉ khi status='checked_out')
 * Áp dụng tương tự cho booking_motorbikes.
 *
 * Query params:
 *   - period: 'week' | 'month' | 'year' | 'custom'  (default 'month')
 *   - month:  'YYYY-MM'  → xem 1 tháng cụ thể (ưu tiên hơn period nếu có)
 *   - startDate, endDate: 'YYYY-MM-DD'  → khi period='custom'
 */
async function getRevenueReport(req, res) {
  try {
    const { period = 'month', month, startDate: qsStart, endDate: qsEnd } = req.query;

    const now = new Date();
    let startDate;
    let endDate = now;
    let effectivePeriod = period;

    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split('-').map(Number);
      startDate = new Date(y, m - 1, 1);
      endDate = new Date(y, m, 0); // ngày cuối tháng
      effectivePeriod = 'month';
    } else if (period === 'custom' && qsStart && qsEnd) {
      startDate = new Date(qsStart);
      endDate = new Date(qsEnd);
    } else {
      switch (period) {
        case 'week':
          startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          break;
        case 'year':
          startDate = new Date(now.getFullYear(), 0, 1);
          endDate = new Date(now.getFullYear(), 11, 31);
          break;
        case 'month':
        default:
          startDate = new Date(now.getFullYear(), now.getMonth(), 1);
          endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      }
    }

    // Format theo LOCAL time (tránh lệch 1 ngày do timezone khi dùng toISOString)
    const fmt = (d) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };
    const startDateStr = fmt(startDate);
    const endDateStr = fmt(endDate);

    // ============ 1. Tiền cọc thu trong kỳ (theo created_at) ============
    const depositRoomRes = await query(`
      SELECT COALESCE(SUM(deposit), 0) AS amount,
             COUNT(*) AS bookings
      FROM bookings
      WHERE status <> 'cancelled'
        AND deposit > 0
        AND DATE(created_at) BETWEEN DATE(?) AND DATE(?)
    `, [startDateStr, endDateStr]);

    const depositMotoRes = await query(`
      SELECT COALESCE(SUM(bm.deposit), 0) AS amount
      FROM booking_motorbikes bm
      JOIN bookings b ON bm.booking_id = b.id
      WHERE b.status <> 'cancelled'
        AND bm.deposit > 0
        AND DATE(b.created_at) BETWEEN DATE(?) AND DATE(?)
    `, [startDateStr, endDateStr]);

    // ============ 2. Tiền còn lại thu khi checkout ============
    // LƯU Ý: bookings.total_amount đã cộng cả tiền xe (recalculateTotal),
    // nên phần "còn lại phòng" phải TRỪ Σ booking_motorbikes.total_amount để không double-count.
    const remainingRoomRes = await query(`
      SELECT COALESCE(SUM(GREATEST(
               b.total_amount - b.deposit
               - COALESCE((SELECT SUM(bm.total_amount) FROM booking_motorbikes bm WHERE bm.booking_id = b.id), 0)
             , 0)), 0) AS amount,
             COUNT(*) AS bookings
      FROM bookings b
      WHERE b.status = 'checked_out'
        AND DATE(b.check_out_date) BETWEEN DATE(?) AND DATE(?)
    `, [startDateStr, endDateStr]);

    const remainingMotoRes = await query(`
      SELECT COALESCE(SUM(GREATEST(bm.total_amount - bm.deposit, 0)), 0) AS amount
      FROM booking_motorbikes bm
      JOIN bookings b ON bm.booking_id = b.id
      WHERE b.status = 'checked_out'
        AND DATE(b.check_out_date) BETWEEN DATE(?) AND DATE(?)
    `, [startDateStr, endDateStr]);

    const depositRoom = Number(depositRoomRes[0].amount) || 0;
    const depositMoto = Number(depositMotoRes[0].amount) || 0;
    const remainingRoom = Number(remainingRoomRes[0].amount) || 0;
    const remainingMoto = Number(remainingMotoRes[0].amount) || 0;

    const totalDeposit = depositRoom + depositMoto;
    const totalRemaining = remainingRoom + remainingMoto;
    const totalRevenue = totalDeposit + totalRemaining;
    const totalCheckedOut = Number(remainingRoomRes[0].bookings) || 0;
    const totalNewBookings = Number(depositRoomRes[0].bookings) || 0;

    // ============ 3. Chart theo ngày (deposit + remaining) ============
    const depositByDate = await query(`
      SELECT DATE(created_at) AS d, SUM(deposit) AS amount
      FROM bookings
      WHERE status <> 'cancelled' AND deposit > 0
        AND DATE(created_at) BETWEEN DATE(?) AND DATE(?)
      GROUP BY DATE(created_at)
    `, [startDateStr, endDateStr]);

    const depositMotoByDate = await query(`
      SELECT DATE(b.created_at) AS d, SUM(bm.deposit) AS amount
      FROM booking_motorbikes bm
      JOIN bookings b ON bm.booking_id = b.id
      WHERE b.status <> 'cancelled' AND bm.deposit > 0
        AND DATE(b.created_at) BETWEEN DATE(?) AND DATE(?)
      GROUP BY DATE(b.created_at)
    `, [startDateStr, endDateStr]);

    const remainingByDate = await query(`
      SELECT DATE(b.check_out_date) AS d,
             SUM(GREATEST(
               b.total_amount - b.deposit
               - COALESCE((SELECT SUM(bm.total_amount) FROM booking_motorbikes bm WHERE bm.booking_id = b.id), 0)
             , 0)) AS amount
      FROM bookings b
      WHERE b.status = 'checked_out'
        AND DATE(b.check_out_date) BETWEEN DATE(?) AND DATE(?)
      GROUP BY DATE(b.check_out_date)
    `, [startDateStr, endDateStr]);

    const remainingMotoByDate = await query(`
      SELECT DATE(b.check_out_date) AS d, SUM(GREATEST(bm.total_amount - bm.deposit, 0)) AS amount
      FROM booking_motorbikes bm
      JOIN bookings b ON bm.booking_id = b.id
      WHERE b.status = 'checked_out'
        AND DATE(b.check_out_date) BETWEEN DATE(?) AND DATE(?)
      GROUP BY DATE(b.check_out_date)
    `, [startDateStr, endDateStr]);

    // Merge into map: date -> { deposit, remaining }
    const map = new Map();
    const bucket = (d) => {
      const dt = d instanceof Date ? d : new Date(d);
      const key = fmt(dt);
      if (!map.has(key)) map.set(key, { deposit: 0, remaining: 0 });
      return map.get(key);
    };
    depositByDate.forEach(r => { bucket(r.d).deposit += Number(r.amount) || 0; });
    depositMotoByDate.forEach(r => { bucket(r.d).deposit += Number(r.amount) || 0; });
    remainingByDate.forEach(r => { bucket(r.d).remaining += Number(r.amount) || 0; });
    remainingMotoByDate.forEach(r => { bucket(r.d).remaining += Number(r.amount) || 0; });

    const chartData = [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, v]) => ({
        date: new Date(key).toLocaleDateString('vi-VN'),
        rawDate: key,
        deposit: v.deposit,
        remaining: v.remaining,
        revenue: v.deposit + v.remaining,
      }));

    // ============ 4. Top rooms (theo doanh thu thực) ============
    // Doanh thu 1 phòng = cọc booking (created trong kỳ) + phần còn lại (checkout trong kỳ)
    const roomStats = await query(`
      SELECT r.room_number AS name,
        SUM(CASE
              WHEN b.status <> 'cancelled'
                   AND DATE(b.created_at) BETWEEN DATE(?) AND DATE(?)
              THEN b.deposit ELSE 0 END)
        + SUM(CASE
              WHEN b.status = 'checked_out'
                   AND DATE(b.check_out_date) BETWEEN DATE(?) AND DATE(?)
              THEN GREATEST(
                     b.total_amount - b.deposit
                     - COALESCE((SELECT SUM(bm.total_amount) FROM booking_motorbikes bm WHERE bm.booking_id = b.id), 0)
                   , 0)
              ELSE 0 END) AS revenue,
        SUM(CASE
              WHEN b.status = 'checked_out'
                   AND DATE(b.check_out_date) BETWEEN DATE(?) AND DATE(?)
              THEN 1 ELSE 0 END) AS bookings
      FROM bookings b
      JOIN rooms r ON b.room_id = r.id
      WHERE (DATE(b.created_at) BETWEEN DATE(?) AND DATE(?))
         OR (DATE(b.check_out_date) BETWEEN DATE(?) AND DATE(?))
      GROUP BY r.id, r.room_number
      HAVING revenue > 0
      ORDER BY revenue DESC
      LIMIT 5
    `, [
      startDateStr, endDateStr, startDateStr, endDateStr,
      startDateStr, endDateStr, startDateStr, endDateStr,
      startDateStr, endDateStr,
    ]);

    // ============ 5. Top motorbikes ============
    const motorbikeStats = await query(`
      SELECT m.name,
        SUM(CASE
              WHEN b.status <> 'cancelled'
                   AND DATE(b.created_at) BETWEEN DATE(?) AND DATE(?)
              THEN bm.deposit ELSE 0 END)
        + SUM(CASE
              WHEN b.status = 'checked_out'
                   AND DATE(b.check_out_date) BETWEEN DATE(?) AND DATE(?)
              THEN GREATEST(bm.total_amount - bm.deposit, 0) ELSE 0 END) AS revenue,
        SUM(CASE
              WHEN b.status = 'checked_out'
                   AND DATE(b.check_out_date) BETWEEN DATE(?) AND DATE(?)
              THEN 1 ELSE 0 END) AS rentals
      FROM booking_motorbikes bm
      JOIN motorbikes m ON bm.motorbike_id = m.id
      JOIN bookings b ON bm.booking_id = b.id
      WHERE (DATE(b.created_at) BETWEEN DATE(?) AND DATE(?))
         OR (DATE(b.check_out_date) BETWEEN DATE(?) AND DATE(?))
      GROUP BY m.id, m.name
      HAVING revenue > 0
      ORDER BY revenue DESC
      LIMIT 5
    `, [
      startDateStr, endDateStr, startDateStr, endDateStr,
      startDateStr, endDateStr, startDateStr, endDateStr,
      startDateStr, endDateStr,
    ]);

    // ============ 6. Occupancy ============
    const roomsResult = await query('SELECT COUNT(*) as total FROM rooms WHERE status = "available"');
    const totalRooms = roomsResult[0].total || 1;
    const daysInPeriod = Math.max(1, Math.ceil((endDate.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000)) + 1);
    const totalPossibleNights = totalRooms * daysInPeriod;

    const bookedNightsResult = await query(`
      SELECT COALESCE(SUM(
        GREATEST(0, DATEDIFF(
          LEAST(check_out_date, ?),
          GREATEST(check_in_date, ?)
        ))
      ), 0) as nights
      FROM bookings
      WHERE status IN ('checked_in','checked_out')
        AND DATE(check_out_date) >= DATE(?)
        AND DATE(check_in_date) <= DATE(?)
    `, [endDateStr, startDateStr, startDateStr, endDateStr]);

    const bookedNights = Number(bookedNightsResult[0].nights) || 0;
    const occupancyRate = totalPossibleNights > 0 ? (bookedNights / totalPossibleNights) * 100 : 0;

    res.json({
      period: effectivePeriod,
      startDate: startDateStr,
      endDate: endDateStr,
      summary: {
        totalRevenue,
        totalDeposit,
        totalRemaining,
        depositRoom,
        depositMoto,
        remainingRoom,
        remainingMoto,
        totalBookings: totalCheckedOut,
        totalNewBookings,
        occupancyRate: Math.min(100, occupancyRate),
        avgRevenuePerBooking: totalCheckedOut > 0 ? totalRevenue / totalCheckedOut : 0,
      },
      chartData,
      roomStats: roomStats.map(r => ({
        name: r.name,
        bookings: Number(r.bookings) || 0,
        revenue: Number(r.revenue) || 0,
      })),
      motorbikeStats: motorbikeStats.map(m => ({
        name: m.name,
        rentals: Number(m.rentals) || 0,
        revenue: Number(m.revenue) || 0,
      })),
    });
  } catch (error) {
    console.error('Get revenue report error:', error);
    res.status(500).json({ error: 'Lỗi lấy báo cáo doanh thu' });
  }
}

/**
 * Chi tiết dòng tiền doanh thu trong kỳ.
 * Trả về từng khoản (cọc / còn lại, phòng / xe) để admin đối soát.
 */
async function getRevenueDetails(req, res) {
  try {
    const { period = 'month', month, startDate: qsStart, endDate: qsEnd } = req.query;
    const now = new Date();
    let startDate, endDate = now;

    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split('-').map(Number);
      startDate = new Date(y, m - 1, 1);
      endDate = new Date(y, m, 0);
    } else if (period === 'custom' && qsStart && qsEnd) {
      startDate = new Date(qsStart);
      endDate = new Date(qsEnd);
    } else {
      switch (period) {
        case 'week':
          startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000); break;
        case 'year':
          startDate = new Date(now.getFullYear(), 0, 1);
          endDate = new Date(now.getFullYear(), 11, 31); break;
        default:
          startDate = new Date(now.getFullYear(), now.getMonth(), 1);
          endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      }
    }

    const fmt = (d) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };
    const s = fmt(startDate);
    const e = fmt(endDate);

    // Cọc theo created_at: mỗi booking chỉ có 1 dòng bill, chi tiết cọc phòng/xe ẩn bên dưới.
    const depositBookings = await query(`
      SELECT b.id, b.guest_name, b.guest_phone,
             r.room_number AS main_room_name,
             b.deposit,
             COALESCE((SELECT SUM(bm.deposit) FROM booking_motorbikes bm WHERE bm.booking_id = b.id), 0) AS motorbike_deposit_total,
             DATE(b.created_at) AS date,
             b.check_in_date, b.check_out_date, b.status
      FROM bookings b
      LEFT JOIN rooms r ON b.room_id = r.id
      WHERE b.status <> 'cancelled'
        AND DATE(b.created_at) BETWEEN DATE(?) AND DATE(?)
        AND (
          b.deposit > 0 OR EXISTS (
            SELECT 1 FROM booking_motorbikes bm WHERE bm.booking_id = b.id AND bm.deposit > 0
          )
        )
      ORDER BY b.created_at DESC
    `, [s, e]);

    const depositBookingIds = depositBookings.map(b => b.id);
    let depositMotorbikesByBooking = {};
    if (depositBookingIds.length > 0) {
      const placeholders = depositBookingIds.map(() => '?').join(',');
      const depositMotoRows = await query(
        `SELECT bm.booking_id, bm.deposit, m.name AS item_name
         FROM booking_motorbikes bm
         LEFT JOIN motorbikes m ON bm.motorbike_id = m.id
         WHERE bm.booking_id IN (${placeholders}) AND bm.deposit > 0`, depositBookingIds
      );
      depositMotoRows.forEach(row => {
        (depositMotorbikesByBooking[row.booking_id] ||= []).push(row);
      });
    }

    const depositRows = [];
    for (const b of depositBookings) {
      const dateStr = b.date instanceof Date ? fmt(b.date) : String(b.date).split('T')[0];
      const roomDeposit = Number(b.deposit) || 0;
      const motoDepositTotal = Number(b.motorbike_deposit_total) || 0;
      const totalDeposit = roomDeposit + motoDepositTotal;
      if (totalDeposit <= 0) continue;

      // Note ngắn gọn để đối soát: cọc gồm những khoản nào.
      const noteParts = [];
      if (roomDeposit > 0) noteParts.push(`phòng ${b.main_room_name || ''}`.trim());
      (depositMotorbikesByBooking[b.id] || []).forEach(m => {
        if ((Number(m.deposit) || 0) > 0) noteParts.push(`xe ${m.item_name || ''}`.trim());
      });
      const label = noteParts.length ? `Cọc ${noteParts.join(' + ')}` : 'Cọc';

      depositRows.push({
        bookingId: b.id, guestName: b.guest_name, guestPhone: b.guest_phone,
        checkInDate: b.check_in_date, checkOutDate: b.check_out_date, status: b.status,
        date: dateStr, type: 'deposit',
        category: 'bill',
        itemName: label,
        amount: totalDeposit,
        isDetail: false,
      });
    }

    // Booking đã checkout trong kỳ: mỗi bill chỉ hiện 1 dòng "còn lại" = tổng bill - tổng cọc.
    // Chi tiết phòng chính/phòng phụ/phụ thu/xe máy được trả kèm isDetail=true để UI chỉ bung khi bấm xem.
    const checkedOutBookings = await query(`
      SELECT b.id, b.guest_name, b.guest_phone,
             b.room_price, b.deposit, b.total_amount,
             COALESCE((SELECT SUM(bm.deposit) FROM booking_motorbikes bm WHERE bm.booking_id = b.id), 0) AS motorbike_deposit_total,
             b.check_in_date, b.check_out_date, b.status,
             r.room_number AS main_room_name,
             DATE(b.check_out_date) AS date
      FROM bookings b
      LEFT JOIN rooms r ON b.room_id = r.id
      WHERE b.status = 'checked_out'
        AND DATE(b.check_out_date) BETWEEN DATE(?) AND DATE(?)
      ORDER BY b.check_out_date DESC
    `, [s, e]);

    const bookingIds = checkedOutBookings.map(b => b.id);
    let addlRoomsByBooking = {};
    let surchargesByBooking = {};
    let motorbikesByBooking = {};
    if (bookingIds.length > 0) {
      const placeholders = bookingIds.map(() => '?').join(',');
      const addlRows = await query(
        `SELECT br.booking_id, br.room_price, r.room_number
         FROM booking_rooms br LEFT JOIN rooms r ON br.room_id = r.id
         WHERE br.booking_id IN (${placeholders})`, bookingIds
      );
      addlRows.forEach(row => {
        (addlRoomsByBooking[row.booking_id] ||= []).push(row);
      });
      const surRows = await query(
        `SELECT booking_id, description, amount FROM surcharges
         WHERE booking_id IN (${placeholders})`, bookingIds
      );
      surRows.forEach(row => {
        (surchargesByBooking[row.booking_id] ||= []).push(row);
      });
      const motoRows = await query(
        `SELECT bm.booking_id, bm.total_amount, m.name
         FROM booking_motorbikes bm LEFT JOIN motorbikes m ON bm.motorbike_id = m.id
         WHERE bm.booking_id IN (${placeholders})`, bookingIds
      );
      motoRows.forEach(row => {
        (motorbikesByBooking[row.booking_id] ||= []).push(row);
      });
    }

    const remainingRows = [];
    for (const b of checkedOutBookings) {
      const dateStr = b.date instanceof Date ? fmt(b.date) : String(b.date).split('T')[0];
      const common = {
        bookingId: b.id, guestName: b.guest_name, guestPhone: b.guest_phone,
        checkInDate: b.check_in_date, checkOutDate: b.check_out_date, status: b.status,
        date: dateStr, type: 'remaining',
      };
      const totalDeposit = (Number(b.deposit) || 0) + (Number(b.motorbike_deposit_total) || 0);
      const billRemaining = Math.max((Number(b.total_amount) || 0) - totalDeposit, 0);
      if (billRemaining <= 0) continue;

      remainingRows.push({
        ...common,
        category: 'bill',
        itemName: `Bill phòng ${b.main_room_name || ''}`.trim(),
        amount: billRemaining,
        isDetail: false,
      });

      // Chi tiết hiển thị số tiền còn lại của từng hạng mục sau khi trừ cọc theo thứ tự.
      let depositLeft = totalDeposit;
      const items = [
        { category: 'room', label: b.main_room_name || 'Phòng chính', amount: Number(b.room_price) || 0 },
        ...(addlRoomsByBooking[b.id] || []).map(r => ({
          category: 'additional_room', label: `Phòng phụ ${r.room_number || ''}`.trim(), amount: Number(r.room_price) || 0
        })),
        ...(surchargesByBooking[b.id] || []).map(sc => ({
          category: 'surcharge', label: `Phụ thu: ${sc.description || ''}`.trim(), amount: Number(sc.amount) || 0
        })),
        ...(motorbikesByBooking[b.id] || []).map(m => ({
          category: 'motorbike', label: m.name || 'Xe máy', amount: Number(m.total_amount) || 0
        })),
      ];
      for (const it of items) {
        const applied = Math.min(depositLeft, it.amount);
        const net = it.amount - applied;
        depositLeft -= applied;
        if (net > 0) {
          const label = applied > 0
            ? `${it.label} (đã trừ cọc ${applied.toLocaleString('vi-VN')}đ / ${it.amount.toLocaleString('vi-VN')}đ)`
            : it.label;
          remainingRows.push({ ...common, category: it.category, itemName: label, amount: net, isDetail: true });
        }
      }
    }

    const items = [
      ...depositRows,
      ...remainingRows,
    ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

    const totals = items.reduce((acc, it) => {
      if (!it.isDetail) {
        acc.total += it.amount;
        if (it.type === 'deposit') acc.deposit += it.amount; else acc.remaining += it.amount;
      } else if (it.category === 'motorbike') {
        acc.motorbike += it.amount;
      } else {
        acc.room += it.amount;
      }
      return acc;
    }, { total: 0, deposit: 0, remaining: 0, room: 0, motorbike: 0 });

    res.json({ startDate: s, endDate: e, totals, items });
  } catch (error) {
    console.error('Get revenue details error:', error);
    res.status(500).json({ error: 'Lỗi lấy chi tiết doanh thu' });
  }
}

module.exports = {
  getRevenueReport,
  getRevenueDetails,
};
