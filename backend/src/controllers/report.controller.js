const { query } = require('../config/database');

/**
 * Get revenue report
 * Only counts bookings that have checked_out (actual revenue collected)
 */
async function getRevenueReport(req, res) {
  try {
    const { period = 'month' } = req.query;
    
    const now = new Date();
    let startDate;
    
    switch (period) {
      case 'week':
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case 'month':
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        break;
      case 'year':
        startDate = new Date(now.getFullYear(), 0, 1);
        break;
      default:
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
    }
    
    const startDateStr = startDate.toISOString().split('T')[0];
    const endDateStr = now.toISOString().split('T')[0];
    
    // Total revenue - ONLY from checked_out bookings (actual collected revenue)
    const revenueResult = await query(`
      SELECT COALESCE(SUM(total_amount), 0) as total_revenue,
             COUNT(*) as total_bookings
      FROM bookings
      WHERE status = 'checked_out'
      AND DATE(check_out_date) >= DATE(?)
      AND DATE(check_out_date) <= DATE(?)
    `, [startDateStr, endDateStr]);
    
    // Revenue by date (for chart) - only checked_out
    const revenueByDate = await query(`
      SELECT DATE(check_out_date) as date,
             SUM(total_amount) as revenue,
             COUNT(*) as bookings
      FROM bookings
      WHERE status = 'checked_out'
      AND DATE(check_out_date) >= DATE(?)
      AND DATE(check_out_date) <= DATE(?)
      GROUP BY DATE(check_out_date)
      ORDER BY date ASC
    `, [startDateStr, endDateStr]);
    
    // Room stats - top rooms by number of checked_out bookings
    const roomStats = await query(`
      SELECT r.room_number as name,
             COUNT(b.id) as bookings,
             COALESCE(SUM(b.total_amount), 0) as revenue
      FROM bookings b
      JOIN rooms r ON b.room_id = r.id
      WHERE b.status = 'checked_out'
      AND DATE(b.check_out_date) >= DATE(?)
      AND DATE(b.check_out_date) <= DATE(?)
      GROUP BY r.id, r.room_number
      ORDER BY bookings DESC
      LIMIT 5
    `, [startDateStr, endDateStr]);
    
    // Motorbike stats - top rented motorbikes
    const motorbikeStats = await query(`
      SELECT m.name,
             COUNT(bm.id) as rentals,
             COALESCE(SUM(bm.total_amount), 0) as revenue
      FROM booking_motorbikes bm
      JOIN motorbikes m ON bm.motorbike_id = m.id
      JOIN bookings b ON bm.booking_id = b.id
      WHERE b.status = 'checked_out'
      AND DATE(b.check_out_date) >= DATE(?)
      AND DATE(b.check_out_date) <= DATE(?)
      GROUP BY m.id, m.name
      ORDER BY rentals DESC
      LIMIT 5
    `, [startDateStr, endDateStr]);
    
    // Calculate occupancy rate
    const roomsResult = await query('SELECT COUNT(*) as total FROM rooms WHERE status = "available"');
    const totalRooms = roomsResult[0].total || 1;
    const daysInPeriod = Math.max(1, Math.ceil((now.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000)));
    const totalPossibleNights = totalRooms * daysInPeriod;
    
    // Calculate booked nights from checked_out bookings in period
    const bookedNightsResult = await query(`
      SELECT COALESCE(SUM(
        DATEDIFF(
          LEAST(check_out_date, ?),
          GREATEST(check_in_date, ?)
        )
      ), 0) as nights
      FROM bookings
      WHERE status = 'checked_out'
      AND DATE(check_out_date) >= DATE(?)
      AND DATE(check_in_date) <= DATE(?)
    `, [endDateStr, startDateStr, startDateStr, endDateStr]);
    
    const bookedNights = Number(bookedNightsResult[0].nights) || 0;
    const occupancyRate = totalPossibleNights > 0 ? (bookedNights / totalPossibleNights) * 100 : 0;
    
    // Format revenue by date for chart
    const chartData = revenueByDate.map(row => ({
      date: new Date(row.date).toLocaleDateString('vi-VN'),
      revenue: Number(row.revenue),
      bookings: Number(row.bookings)
    }));
    
    res.json({
      period,
      startDate: startDateStr,
      endDate: endDateStr,
      summary: {
        totalRevenue: Number(revenueResult[0].total_revenue),
        totalBookings: Number(revenueResult[0].total_bookings),
        occupancyRate: Math.min(100, occupancyRate),
        avgRevenuePerBooking: revenueResult[0].total_bookings > 0 
          ? Number(revenueResult[0].total_revenue) / Number(revenueResult[0].total_bookings)
          : 0
      },
      chartData,
      roomStats: roomStats.map(r => ({
        name: r.name,
        bookings: Number(r.bookings),
        revenue: Number(r.revenue)
      })),
      motorbikeStats: motorbikeStats.map(m => ({
        name: m.name,
        rentals: Number(m.rentals),
        revenue: Number(m.revenue)
      }))
    });
  } catch (error) {
    console.error('Get revenue report error:', error);
    res.status(500).json({ error: 'Lỗi lấy báo cáo doanh thu' });
  }
}

module.exports = {
  getRevenueReport
};
