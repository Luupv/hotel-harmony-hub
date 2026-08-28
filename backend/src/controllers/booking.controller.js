const { v4: uuidv4 } = require('uuid');
const { query, getConnection } = require('../config/database');
const { triggerCalendarBackup } = require('./googleSheets.controller');
const { createTasksForBooking, syncAssignmentsForBooking } = require('./housekeeping.controller');

// Helper to format date as YYYY-MM-DD string (local timezone)
function formatDateString(date) {
  if (!date) return null;
  if (typeof date === 'string') {
    if (/^\d{4}-\d{2}-\d{2}/.test(date)) return date.substring(0, 10);
    return date;
  }
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Get today in Vietnam timezone (UTC+7)
function getVnToday() {
  const now = new Date();
  const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return `${vn.getUTCFullYear()}-${String(vn.getUTCMonth() + 1).padStart(2, '0')}-${String(vn.getUTCDate()).padStart(2, '0')}`;
}

function formatBookingDates(booking) {
  if (!booking) return booking;
  return {
    ...booking,
    check_in_date: formatDateString(booking.check_in_date),
    check_out_date: formatDateString(booking.check_out_date),
  };
}

// ============ Sanitization for restricted roles ============
function sanitizeBookingForRestrictedRole(booking, user) {
  if (!booking || !user || !user.isCollaborator) return booking;
  return { ...booking, guest_phone: null, room_price: null, deposit: null, total_amount: null };
}
function sanitizeAdditionalRoomForRestrictedRole(room, user) {
  if (!room || !user || !user.isCollaborator) return room;
  return { ...room, room_price: null };
}
function sanitizeMotorbikeForRestrictedRole(motorbike, user) {
  if (!motorbike || !user || !user.isCollaborator) return motorbike;
  return { ...motorbike, price_per_day: null, deposit: null, total_amount: null };
}
function sanitizeSurchargeForRestrictedRole(surcharge, user) {
  if (!surcharge || !user || !user.isCollaborator) return surcharge;
  return { ...surcharge, amount: null };
}

// ============ Conflict check helper (transactional, includes OTA) ============
// Uses FOR UPDATE to serialize conflicting booking attempts.
async function checkRoomConflictInTx(
  conn, roomId, checkIn, checkOut, excludeBookingId,
  checkInTime = '14:00:00', checkOutTime = '12:00:00'
) {
  // Fix race condition: khi chưa có booking nào trùng lịch, `SELECT ... FOR UPDATE`
  // trên bookings/booking_rooms KHÔNG lock được row nào (không có phantom-row lock),
  // nên 2 request tạo booking song song có thể cùng thấy "không conflict" và cùng INSERT.
  // Lock chính row của phòng để serialize mọi thao tác đặt phòng cho cùng 1 room.
  await conn.execute('SELECT id FROM rooms WHERE id = ? FOR UPDATE', [roomId]);

  // Primary room in bookings
  const requestedStart = `${checkIn} ${checkInTime}`;
  const requestedEnd = `${checkOut} ${checkOutTime}`;
  const p1 = [roomId, requestedEnd, requestedStart];
  let sql1 = `SELECT b.id, b.guest_name FROM bookings b
              WHERE b.room_id = ?
              AND b.status NOT IN ('cancelled', 'checked_out')
              AND TIMESTAMP(DATE(b.check_in_date), COALESCE(b.check_in_time, '14:00:00')) < TIMESTAMP(?)
              AND TIMESTAMP(DATE(b.check_out_date), COALESCE(b.check_out_time, '12:00:00')) > TIMESTAMP(?)`;
  if (excludeBookingId) { sql1 += ' AND b.id != ?'; p1.push(excludeBookingId); }
  sql1 += ' FOR UPDATE';
  const [r1] = await conn.execute(sql1, p1);
  if (r1.length) return { conflict: true, guestName: r1[0].guest_name, source: 'internal' };

  // Additional rooms in booking_rooms (dùng ngày/giờ riêng của phòng phụ nếu có)
  const p2 = [roomId, requestedEnd, requestedStart];
  let sql2 = `SELECT b.id, b.guest_name FROM booking_rooms br
              INNER JOIN bookings b ON br.booking_id = b.id
              WHERE br.room_id = ?
              AND b.status NOT IN ('cancelled', 'checked_out')
              AND TIMESTAMP(DATE(COALESCE(br.check_in_date, b.check_in_date)), COALESCE(br.check_in_time, b.check_in_time, '14:00:00')) < TIMESTAMP(?)
              AND TIMESTAMP(DATE(COALESCE(br.check_out_date, b.check_out_date)), COALESCE(br.check_out_time, b.check_out_time, '12:00:00')) > TIMESTAMP(?)`;
  if (excludeBookingId) { sql2 += ' AND b.id != ?'; p2.push(excludeBookingId); }
  sql2 += ' FOR UPDATE';
  const [r2] = await conn.execute(sql2, p2);
  if (r2.length) return { conflict: true, guestName: r2[0].guest_name, source: 'internal' };


  // External bookings (OTA). Bỏ qua block OTA đã được attach vào chính booking đang sửa,
  // nếu không nhân viên sẽ không đổi/gia hạn được ngày của booking gốc từ OTA.
  const p3 = [roomId, checkOut, checkIn];
  let sql3 = `SELECT id, summary, source_name FROM external_bookings
              WHERE room_id = ? AND check_in_date < ? AND check_out_date > ?`;
  if (excludeBookingId) { sql3 += ' AND (booking_id IS NULL OR booking_id != ?)'; p3.push(excludeBookingId); }
  const [r3] = await conn.execute(sql3, p3);
  if (r3.length) return { conflict: true, guestName: r3[0].summary || 'OTA', source: r3[0].source_name || 'OTA' };


  return { conflict: false };
}

async function getAll(req, res) {
  try {
    const { status, roomId, startDate, endDate } = req.query;
    let sql = `
      SELECT b.*, r.room_number, rt.name as room_type_name, rt.base_price
      FROM bookings b
      LEFT JOIN rooms r ON b.room_id = r.id
      LEFT JOIN room_types rt ON r.room_type_id = rt.id
      WHERE 1=1
    `;
    const params = [];
    if (status) { sql += ' AND b.status = ?'; params.push(status); }
    if (roomId) { sql += ' AND b.room_id = ?'; params.push(roomId); }
    if (startDate) { sql += ' AND b.check_out_date >= ?'; params.push(startDate); }
    if (endDate) { sql += ' AND b.check_in_date <= ?'; params.push(endDate); }
    sql += ' ORDER BY b.check_in_date DESC';

    const bookings = await query(sql, params);
    const formattedBookings = bookings
      .map(booking => sanitizeBookingForRestrictedRole(booking, req.user))
      .map(formatBookingDates);
    res.json(formattedBookings);
  } catch (error) {
    console.error('Get bookings error:', error);
    res.status(500).json({ error: 'Lỗi lấy danh sách booking' });
  }
}

async function getById(req, res) {
  try {
    const { id } = req.params;
    const bookings = await query(
      `SELECT b.*, r.room_number, rt.name as room_type_name, rt.base_price
       FROM bookings b
       LEFT JOIN rooms r ON b.room_id = r.id
       LEFT JOIN room_types rt ON r.room_type_id = rt.id
       WHERE b.id = ?`, [id]
    );
    if (bookings.length === 0) return res.status(404).json({ error: 'Không tìm thấy booking' });
    let booking = bookings[0];

    const [motorbikes, surcharges, additionalRooms] = await Promise.all([
      query(
        `SELECT bm.*, m.name as motorbike_name, m.license_plate
         FROM booking_motorbikes bm
         LEFT JOIN motorbikes m ON bm.motorbike_id = m.id
         WHERE bm.booking_id = ?`, [id]
      ),
      query('SELECT * FROM surcharges WHERE booking_id = ?', [id]),
      query(
        `SELECT br.*, r.room_number, rt.name as room_type_name, rt.base_price
         FROM booking_rooms br
         LEFT JOIN rooms r ON br.room_id = r.id
         LEFT JOIN room_types rt ON r.room_type_id = rt.id
         WHERE br.booking_id = ?`, [id]
      ),
    ]);

    const formattedMotorbikes = motorbikes
      .map(m => sanitizeMotorbikeForRestrictedRole(m, req.user))
      .map(m => ({ ...m, start_date: formatDateString(m.start_date), end_date: formatDateString(m.end_date) }));
    const formattedSurcharges = surcharges.map(s => sanitizeSurchargeForRestrictedRole(s, req.user));
    const formattedAdditionalRooms = additionalRooms.map(r => sanitizeAdditionalRoomForRestrictedRole(r, req.user));
    booking = sanitizeBookingForRestrictedRole(booking, req.user);

    res.json({
      ...formatBookingDates(booking),
      motorbikes: formattedMotorbikes,
      surcharges: formattedSurcharges,
      additional_rooms: formattedAdditionalRooms
    });
  } catch (error) {
    console.error('Get booking error:', error);
    res.status(500).json({ error: 'Lỗi lấy thông tin booking' });
  }
}

async function create(req, res) {
  const { id: clientId, roomId, guestName, guestPhone, checkInDate, checkOutDate, checkInTime, checkOutTime, roomPrice, deposit, notes, roomLocked, linkedBookingId } = req.body;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
  const normalizeTime = (t, fallback) => (t && TIME_RE.test(t)) ? (t.length === 5 ? `${t}:00` : t) : fallback;
  const ciTime = normalizeTime(checkInTime, '14:00:00');
  const coTime = normalizeTime(checkOutTime, '12:00:00');

  // Validation
  if (!checkInDate || !checkOutDate) {
    return res.status(400).json({ error: 'Thiếu ngày nhận/trả phòng' });
  }
  if (checkOutDate <= checkInDate) {
    return res.status(400).json({ error: 'Ngày trả phòng phải sau ngày nhận phòng' });
  }
  const vnToday = getVnToday();
  if (checkInDate < vnToday) {
    return res.status(400).json({ error: 'Ngày nhận phòng không được ở quá khứ' });
  }

  const conn = await getConnection();
  try {
    await conn.beginTransaction();

    if (roomId) {
      const conflict = await checkRoomConflictInTx(conn, roomId, checkInDate, checkOutDate, null, ciTime, coTime);
      if (conflict.conflict) {
        await conn.rollback();
        return res.status(409).json({
          error: conflict.source === 'internal'
            ? `Phòng đã được đặt bởi "${conflict.guestName}" trong khoảng thời gian này`
            : `Phòng bị chặn bởi ${conflict.source}`
        });
      }
    }

    const id = (clientId && UUID_RE.test(clientId)) ? clientId : uuidv4();

    // Idempotency: nếu client gửi lại cùng id (retry từ queue offline) → trả lại record đã tồn tại
    if (clientId) {
      const [exist] = await conn.execute('SELECT id, room_id, guest_name, guest_phone, check_in_date, check_out_date, room_price, deposit, total_amount, status, notes, room_locked, linked_booking_id FROM bookings WHERE id = ?', [id]);
      if (exist.length) {
        await conn.commit();
        return res.status(200).json(formatBookingDates(exist[0]));
      }
    }
    const totalAmount = Math.round(Number(roomPrice || 0));
    const lockedFlag = roomLocked ? 1 : 0;
    const linkedId = (linkedBookingId && UUID_RE.test(linkedBookingId)) ? linkedBookingId : null;

    await conn.execute(
      `INSERT INTO bookings (id, room_id, guest_name, guest_phone, check_in_date, check_out_date,
       check_in_time, check_out_time,
       room_price, deposit, total_amount, notes, created_by, room_locked, linked_booking_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, roomId || null, guestName, guestPhone, checkInDate, checkOutDate, ciTime, coTime,
       roomPrice || 0, deposit || 0, totalAmount, notes || null, req.user.id, lockedFlag, linkedId]
    );

    await conn.commit();
    res.status(201).json({
      id, room_id: roomId || null, guest_name: guestName, guest_phone: guestPhone,
      check_in_date: checkInDate, check_out_date: checkOutDate,
      check_in_time: ciTime, check_out_time: coTime,
      room_price: roomPrice || 0, deposit: deposit || 0, total_amount: totalAmount,
      status: 'pending', notes: notes || null, room_locked: lockedFlag, linked_booking_id: linkedId
    });
    triggerCalendarBackup();
  } catch (error) {
    try { await conn.rollback(); } catch {}
    console.error('Create booking error:', error);
    res.status(500).json({ error: 'Lỗi tạo booking' });
  } finally {
    conn.release();
  }
}

// Tạo combo 2 booking đổi phòng giữa kỳ (atomic).
// Body: { guestName, guestPhone, checkInDate, splitDate, checkOutDate,
//         roomAId, roomAPrice, roomBId, roomBPrice, deposit, notes, roomLocked }
async function createCombo(req, res) {
  const {
    guestName, guestPhone, checkInDate, splitDate, checkOutDate,
    roomAId, roomAPrice = 0, roomBId, roomBPrice = 0,
    deposit = 0, notes, roomLocked = true,
  } = req.body || {};

  if (!guestName || !guestPhone || !checkInDate || !splitDate || !checkOutDate || !roomAId || !roomBId) {
    return res.status(400).json({ error: 'Thiếu thông tin combo' });
  }
  if (!(checkInDate < splitDate && splitDate < checkOutDate)) {
    return res.status(400).json({ error: 'Ngày đổi phòng phải nằm giữa nhận và trả phòng' });
  }
  if (roomAId === roomBId) {
    return res.status(400).json({ error: 'Phòng A và B phải khác nhau' });
  }
  const vnToday = getVnToday();
  if (checkInDate < vnToday) {
    return res.status(400).json({ error: 'Ngày nhận phòng không được ở quá khứ' });
  }

  const conn = await getConnection();
  try {
    await conn.beginTransaction();

    const cA = await checkRoomConflictInTx(conn, roomAId, checkInDate, splitDate);
    if (cA.conflict) {
      await conn.rollback();
      return res.status(400).json({ error: `Phòng A trùng lịch với "${cA.guestName}"` });
    }
    const cB = await checkRoomConflictInTx(conn, roomBId, splitDate, checkOutDate);
    if (cB.conflict) {
      await conn.rollback();
      return res.status(400).json({ error: `Phòng B trùng lịch với "${cB.guestName}"` });
    }

    const idA = uuidv4();
    const idB = uuidv4();
    const lockedFlag = roomLocked ? 1 : 0;
    const notesA = `[COMBO 1/2] ${notes || ''} — Đổi sang booking #${idB.slice(0, 8)} ngày ${splitDate}`.trim();
    const notesB = `[COMBO 2/2] ${notes || ''} — Tiếp nối booking #${idA.slice(0, 8)}`.trim();

    await conn.execute(
      `INSERT INTO bookings (id, room_id, guest_name, guest_phone, check_in_date, check_out_date,
       room_price, deposit, total_amount, notes, created_by, room_locked, linked_booking_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [idA, roomAId, guestName, guestPhone, checkInDate, splitDate,
       roomAPrice, deposit, Math.round(Number(roomAPrice || 0)), notesA, req.user.id, lockedFlag, idB]
    );
    await conn.execute(
      `INSERT INTO bookings (id, room_id, guest_name, guest_phone, check_in_date, check_out_date,
       room_price, deposit, total_amount, notes, created_by, room_locked, linked_booking_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [idB, roomBId, guestName, guestPhone, splitDate, checkOutDate,
       roomBPrice, 0, Math.round(Number(roomBPrice || 0)), notesB, req.user.id, lockedFlag, idA]
    );

    await conn.commit();
    triggerCalendarBackup();
    res.status(201).json({
      bookingA: { id: idA, room_id: roomAId, check_in_date: checkInDate, check_out_date: splitDate },
      bookingB: { id: idB, room_id: roomBId, check_in_date: splitDate, check_out_date: checkOutDate },
    });
  } catch (error) {
    try { await conn.rollback(); } catch {}
    console.error('Create combo booking error:', error);
    res.status(500).json({ error: 'Lỗi tạo combo booking' });
  } finally {
    conn.release();
  }
}


async function update(req, res) {
  const { id } = req.params;
  const conn = await getConnection();
  try {
    await conn.beginTransaction();

    const [existing] = await conn.execute('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [id]);
    if (existing.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Không tìm thấy booking' });
    }
    const cur = existing[0];

    const bodyMap = {
      room_id: 'roomId', guest_name: 'guestName', guest_phone: 'guestPhone',
      check_in_date: 'checkInDate', check_out_date: 'checkOutDate',
      check_in_time: 'checkInTime', check_out_time: 'checkOutTime',
      room_price: 'roomPrice', deposit: 'deposit', status: 'status', notes: 'notes',
      room_locked: 'roomLocked'
    };
    const TIME_RE_U = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
    const normTime = (t) => (t && TIME_RE_U.test(t)) ? (t.length === 5 ? `${t}:00` : t) : null;
    const newVals = {};
    for (const [col, bodyField] of Object.entries(bodyMap)) {
      if (req.body[bodyField] !== undefined) {
        if (col === 'room_locked') {
          newVals[col] = req.body[bodyField] ? 1 : 0;
        } else if (col === 'check_in_time' || col === 'check_out_time') {
          const t = normTime(req.body[bodyField]);
          if (t) newVals[col] = t;
        } else {
          newVals[col] = req.body[bodyField];
        }
      }
    }


    // Chặn đổi phòng nếu booking đã khóa (room_locked=1) và người dùng không tự bỏ khóa
    const roomChangeAttempt = newVals.room_id !== undefined && newVals.room_id !== cur.room_id;
    const unlockAttempt = newVals.room_locked !== undefined && newVals.room_locked === 0;
    if (Number(cur.room_locked) === 1 && roomChangeAttempt && !unlockAttempt) {
      await conn.rollback();
      return res.status(423).json({ error: 'Booking này đã khóa phòng yêu cầu. Hãy mở khóa trước khi đổi phòng.' });
    }

    // Bug #3 fix: bỏ vòng lặp trùng lặp làm mất coercion room_locked (0/1).


    if (Object.keys(newVals).length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: 'Không có dữ liệu cập nhật' });
    }

    const newRoomId = newVals.room_id !== undefined ? newVals.room_id : cur.room_id;
    const newCheckIn = newVals.check_in_date || formatDateString(cur.check_in_date);
    const newCheckOut = newVals.check_out_date || formatDateString(cur.check_out_date);
    const newCheckInTime = newVals.check_in_time || cur.check_in_time || '14:00:00';
    const newCheckOutTime = newVals.check_out_time || cur.check_out_time || '12:00:00';
    const newStatus = newVals.status || cur.status;

    if (newCheckOut <= newCheckIn) {
      await conn.rollback();
      return res.status(400).json({ error: 'Ngày trả phòng phải sau ngày nhận phòng' });
    }

    const roomChanged = newVals.room_id !== undefined && newVals.room_id !== cur.room_id;
    const datesChanged =
      (newVals.check_in_date && newVals.check_in_date !== formatDateString(cur.check_in_date)) ||
      (newVals.check_out_date && newVals.check_out_date !== formatDateString(cur.check_out_date));
    const timesChanged =
      (newVals.check_in_time && newVals.check_in_time !== cur.check_in_time) ||
      (newVals.check_out_time && newVals.check_out_time !== cur.check_out_time);

    // Server-side conflict check when room or dates change (skip if booking is closed/cancelled)
    if (newRoomId && (roomChanged || datesChanged || timesChanged) && !['cancelled', 'checked_out'].includes(newStatus)) {
      const conflict = await checkRoomConflictInTx(conn, newRoomId, newCheckIn, newCheckOut, id, newCheckInTime, newCheckOutTime);
      if (conflict.conflict) {
        await conn.rollback();
        return res.status(409).json({
          error: conflict.source === 'internal'
            ? `Phòng đã được đặt bởi "${conflict.guestName}" trong khoảng này`
            : `Phòng bị chặn bởi ${conflict.source}`
        });
      }
      // If dates changed, also validate additional rooms still fit
      if (datesChanged || timesChanged) {
        const [addRooms] = await conn.execute(
          'SELECT br.room_id, r.room_number FROM booking_rooms br LEFT JOIN rooms r ON br.room_id = r.id WHERE br.booking_id = ?',
          [id]
        );
        for (const ar of addRooms) {
          const c = await checkRoomConflictInTx(conn, ar.room_id, newCheckIn, newCheckOut, id, newCheckInTime, newCheckOutTime);
          if (c.conflict) {
            await conn.rollback();
            return res.status(409).json({
              error: `Phòng phụ ${ar.room_number || ''} bị trùng lịch với "${c.guestName}" trong khoảng mới`
            });
          }
        }
      }
    }

    const updates = Object.keys(newVals).map(c => `${c} = ?`);
    // Bug #8 fix: chỉ đánh dấu manual_edited khi các trường guest-facing thay đổi thật sự,
    // tránh việc status flip (vd: cancel) chặn OTA đồng bộ lại về sau.
    const guestFacing = ['guest_name', 'guest_phone', 'check_in_date', 'check_out_date', 'room_price', 'notes'];
    const guestChanged = guestFacing.some((f) => {
      if (newVals[f] === undefined) return false;
      const cmpCur = ['check_in_date', 'check_out_date'].includes(f) ? formatDateString(cur[f]) : cur[f];
      return String(newVals[f] ?? '') !== String(cmpCur ?? '');
    });
    if (guestChanged) updates.push('manual_edited = 1');
    const params = [...Object.values(newVals), id];
    await conn.execute(`UPDATE bookings SET ${updates.join(', ')} WHERE id = ?`, params);

    await conn.commit();

    if (newVals.status === 'checked_out' && cur.status !== 'checked_out') {
      await createTasksForBooking(id);
    }

    // Gia hạn / đổi ngày trả phòng → dời lịch nhận dọn theo ngày mới
    if (newVals.check_out_date && newVals.check_out_date !== formatDateString(cur.check_out_date)) {
      await syncAssignmentsForBooking(id, newVals.check_out_date);
    }

    await recalculateTotal(id);
    triggerCalendarBackup();
    res.json({ message: 'Cập nhật thành công' });
  } catch (error) {
    try { await conn.rollback(); } catch {}
    console.error('Update booking error:', error);
    res.status(500).json({ error: 'Lỗi cập nhật booking' });
  } finally {
    conn.release();
  }
}

async function deleteBooking(req, res) {
  try {
    const { id } = req.params;
    const { purgeBookingCascade, ignoreIcalUid } = require('./ical.controller');

    const rows = await query('SELECT id FROM bookings WHERE id = ?', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Không tìm thấy booking' });

    // Nếu booking đến từ OTA: xóa luôn block ngoài và ghi nhớ UID để sync sau
    // không kéo về lại (trước đây FK/ràng buộc khiến xóa lỗi và kẹt thao tác).
    let externals = [];
    try {
      externals = await query(
        'SELECT id, room_id, ical_uid, check_out_date FROM external_bookings WHERE booking_id = ?', [id]
      );
    } catch { /* bảng chưa tồn tại */ }

    for (const ext of externals) {
      await ignoreIcalUid(ext.room_id, ext.ical_uid, ext.check_out_date);
    }

    await purgeBookingCascade(id);

    if (externals.length > 0) {
      await query(
        `DELETE FROM external_bookings WHERE id IN (${externals.map(() => '?').join(',')})`,
        externals.map((e) => e.id)
      );
    }

    triggerCalendarBackup();
    res.json({ message: 'Xóa thành công' });
  } catch (error) {
    console.error('Delete booking error:', error);
    res.status(500).json({ error: error.message || 'Lỗi xóa booking' });
  }
}

async function checkIn(req, res) {
  const { id } = req.params;
  const conn = await getConnection();
  try {
    await conn.beginTransaction();

    const [bookingRows] = await conn.execute(
      "SELECT * FROM bookings WHERE id = ? AND status = 'pending' FOR UPDATE", [id]
    );
    if (bookingRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: 'Không thể check-in booking này (không tìm thấy hoặc không ở trạng thái chờ)' });
    }
    const booking = bookingRows[0];

    const bookingCheckIn = formatDateString(booking.check_in_date);
    const bookingCheckOut = formatDateString(booking.check_out_date);
    const bookingCheckInTime = booking.check_in_time || '14:00:00';
    const bookingCheckOutTime = booking.check_out_time || '12:00:00';

    if (booking.room_id) {
      const conflict = await checkRoomConflictInTx(
        conn, booking.room_id, bookingCheckIn, bookingCheckOut, id,
        bookingCheckInTime, bookingCheckOutTime
      );
      if (conflict.conflict) {
        await conn.rollback();
        return res.status(409).json({
          error: conflict.source === 'internal'
            ? `Phòng trùng lịch với "${conflict.guestName}" theo ngày và giờ nhận/trả phòng.`
            : `Phòng đang bị chặn bởi ${conflict.source}.`
        });
      }
    }

    const [additionalRooms] = await conn.execute(
      'SELECT br.room_id, r.room_number FROM booking_rooms br LEFT JOIN rooms r ON br.room_id = r.id WHERE br.booking_id = ?',
      [id]
    );
    for (const ar of additionalRooms) {
      const conflict = await checkRoomConflictInTx(
        conn, ar.room_id, bookingCheckIn, bookingCheckOut, id,
        bookingCheckInTime, bookingCheckOutTime
      );
      if (conflict.conflict) {
        await conn.rollback();
        return res.status(409).json({
          error: `Phòng ${ar.room_number || 'phụ'} trùng lịch với "${conflict.guestName}" theo ngày và giờ nhận/trả phòng.`
        });
      }
    }

    await conn.execute("UPDATE bookings SET status = 'checked_in' WHERE id = ?", [id]);
    await conn.commit();
    triggerCalendarBackup();
    res.json({ message: 'Check-in thành công' });
  } catch (error) {
    try { await conn.rollback(); } catch {}
    console.error('Check-in error:', error);
    res.status(500).json({ error: 'Lỗi check-in' });
  } finally {
    conn.release();
  }
}

async function checkOut(req, res) {
  try {
    const { id } = req.params;
    const result = await query(
      "UPDATE bookings SET status = 'checked_out' WHERE id = ? AND status = 'checked_in'", [id]
    );
    if (result.affectedRows === 0) return res.status(400).json({ error: 'Không thể check-out booking này' });
    await createTasksForBooking(id);
    triggerCalendarBackup();
    res.json({ message: 'Check-out thành công' });
  } catch (error) {
    console.error('Check-out error:', error);
    res.status(500).json({ error: 'Lỗi check-out' });
  }
}

// Atomic early checkout: update dates, prices, motorbike totals, and status in ONE transaction.
async function earlyCheckout(req, res) {
  const { id } = req.params;
  const { newCheckOutDate, mainRoomPrice, additionalRoomPrices, motorbikeTotals } = req.body;

  if (!newCheckOutDate) return res.status(400).json({ error: 'Thiếu ngày trả phòng' });
  if (mainRoomPrice === undefined || mainRoomPrice === null) return res.status(400).json({ error: 'Thiếu giá phòng chính' });

  const conn = await getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.execute(
      'SELECT status, check_in_date FROM bookings WHERE id = ? FOR UPDATE', [id]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Không tìm thấy booking' });
    }
    if (rows[0].status !== 'checked_in') {
      await conn.rollback();
      return res.status(400).json({ error: 'Chỉ có thể trả phòng khi đang check-in' });
    }
    const checkInDate = formatDateString(rows[0].check_in_date);
    if (newCheckOutDate < checkInDate) {
      await conn.rollback();
      return res.status(400).json({ error: 'Ngày trả phòng không được trước ngày nhận phòng' });
    }


    await conn.execute(
      "UPDATE bookings SET check_out_date = ?, room_price = ?, status = 'checked_out' WHERE id = ?",
      [newCheckOutDate, Math.round(Number(mainRoomPrice) || 0), id]
    );

    if (Array.isArray(additionalRoomPrices)) {
      for (const r of additionalRoomPrices) {
        if (!r || !r.id) continue;
        await conn.execute(
          'UPDATE booking_rooms SET room_price = ? WHERE id = ? AND booking_id = ?',
          [Math.round(Number(r.roomPrice) || 0), r.id, id]
        );
      }
    }
    if (Array.isArray(motorbikeTotals)) {
      for (const m of motorbikeTotals) {
        if (!m || !m.id) continue;
        // Also shorten end_date if checkout is before original end_date
        await conn.execute(
          `UPDATE booking_motorbikes
           SET total_amount = ?,
               end_date = CASE WHEN end_date > ? THEN ? ELSE end_date END
           WHERE id = ? AND booking_id = ?`,
          [Math.round(Number(m.totalAmount) || 0), newCheckOutDate, newCheckOutDate, m.id, id]
        );
      }
    }

    // Final total (single Math.round on the sum)
    const [b] = await conn.execute('SELECT room_price FROM bookings WHERE id = ?', [id]);
    const [ar] = await conn.execute('SELECT COALESCE(SUM(room_price),0) as t FROM booking_rooms WHERE booking_id = ?', [id]);
    const [mb] = await conn.execute('SELECT COALESCE(SUM(total_amount),0) as t FROM booking_motorbikes WHERE booking_id = ?', [id]);
    const [sc] = await conn.execute('SELECT COALESCE(SUM(amount),0) as t FROM surcharges WHERE booking_id = ?', [id]);
    const total = Math.round(
      Number(b[0].room_price || 0) + Number(ar[0].t) + Number(mb[0].t) + Number(sc[0].t)
    );
    await conn.execute('UPDATE bookings SET total_amount = ? WHERE id = ?', [total, id]);

    await conn.commit();
    await createTasksForBooking(id);
    await syncAssignmentsForBooking(id, newCheckOutDate);
    triggerCalendarBackup();
    res.json({ message: 'Trả phòng thành công', totalAmount: total });
  } catch (error) {
    try { await conn.rollback(); } catch {}
    console.error('Early checkout error:', error);
    res.status(500).json({ error: 'Lỗi trả phòng sớm' });
  } finally {
    conn.release();
  }
}

// ============ Motorbike rentals ============
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
function normTime(t, fallback) {
  if (!t || !TIME_PATTERN.test(t)) return fallback;
  return t.length === 5 ? `${t}:00` : t;
}
function rentalDays(startDate, endDate) {
  const ms = new Date(`${endDate}T00:00:00`) - new Date(`${startDate}T00:00:00`);
  return Math.max(1, Math.round(ms / (1000 * 60 * 60 * 24)));
}

// Kiểm tra trùng lịch xe theo mốc thời gian (ngày + giờ), bỏ qua 1 bản ghi khi sửa.
async function checkMotorbikeConflict(conn, motorbikeId, start, end, excludeRentalId) {
  const params = [motorbikeId, end, start];
  let sql = `SELECT bm.id FROM booking_motorbikes bm
             JOIN bookings b ON bm.booking_id = b.id
             WHERE bm.motorbike_id = ?
             AND b.status NOT IN ('cancelled', 'checked_out')
             AND TIMESTAMP(DATE(bm.start_date), COALESCE(bm.start_time, '14:00:00')) < TIMESTAMP(?)
             AND TIMESTAMP(DATE(bm.end_date), COALESCE(bm.end_time, '12:00:00')) > TIMESTAMP(?)`;
  if (excludeRentalId) { sql += ' AND bm.id != ?'; params.push(excludeRentalId); }
  sql += ' FOR UPDATE';
  const [rows] = await conn.execute(sql, params);
  return rows.length > 0;
}

async function addMotorbike(req, res) {
  const { id: bookingId } = req.params;
  const {
    motorbikeId, startDate, endDate, startTime, endTime,
    pricePerDay, deposit, totalAmount: clientTotalAmount,
  } = req.body;

  const sTime = normTime(startTime, '14:00:00');
  const eTime = normTime(endTime, '12:00:00');

  if (!startDate || !endDate) return res.status(400).json({ error: 'Thiếu ngày thuê xe' });
  if (`${endDate} ${eTime}` <= `${startDate} ${sTime}`) {
    return res.status(400).json({ error: 'Thời điểm trả xe phải sau thời điểm nhận xe' });
  }

  const conn = await getConnection();
  try {
    await conn.beginTransaction();

    const [bookingRows] = await conn.execute(
      'SELECT status FROM bookings WHERE id = ? FOR UPDATE', [bookingId]
    );
    if (bookingRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Không tìm thấy booking' });
    }
    if (['cancelled', 'checked_out'].includes(bookingRows[0].status)) {
      await conn.rollback();
      return res.status(400).json({ error: 'Không thể thêm xe cho booking đã đóng' });
    }

    const conflicting = await checkMotorbikeConflict(
      conn, motorbikeId, `${startDate} ${sTime}`, `${endDate} ${eTime}`, null
    );
    if (conflicting) {
      await conn.rollback();
      return res.status(400).json({ error: 'Xe máy đã được đặt trong khoảng thời gian này' });
    }

    const id = uuidv4();
    const days = rentalDays(startDate, endDate);
    const totalAmount = clientTotalAmount !== undefined && clientTotalAmount > 0
      ? Math.round(Number(clientTotalAmount))
      : Math.round(pricePerDay * days);

    await conn.execute(
      `INSERT INTO booking_motorbikes (id, booking_id, motorbike_id, start_date, end_date,
       start_time, end_time, price_per_day, deposit, total_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, bookingId, motorbikeId, startDate, endDate, sTime, eTime, pricePerDay, deposit || 0, totalAmount]
    );
    await conn.commit();

    await recalculateTotal(bookingId);
    triggerCalendarBackup();
    res.status(201).json({
      id, booking_id: bookingId, motorbike_id: motorbikeId,
      start_date: startDate, end_date: endDate,
      start_time: sTime, end_time: eTime,
      price_per_day: pricePerDay, deposit: deposit || 0, total_amount: totalAmount
    });
  } catch (error) {
    try { await conn.rollback(); } catch {}
    console.error('Add motorbike error:', error);
    res.status(500).json({ error: 'Lỗi thêm thuê xe' });
  } finally {
    conn.release();
  }
}

// Sửa ngày/giờ/giá của một lượt thuê xe đã có
async function updateMotorbike(req, res) {
  const { id: bookingId, motorbikeRentalId } = req.params;
  const { startDate, endDate, startTime, endTime, pricePerDay, totalAmount: clientTotal } = req.body;

  const conn = await getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.execute(
      'SELECT * FROM booking_motorbikes WHERE id = ? AND booking_id = ? FOR UPDATE',
      [motorbikeRentalId, bookingId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Không tìm thấy lượt thuê xe' });
    }
    const cur = rows[0];

    const sDate = startDate || formatDateString(cur.start_date);
    const eDate = endDate || formatDateString(cur.end_date);
    const sTime = normTime(startTime, cur.start_time || '14:00:00');
    const eTime = normTime(endTime, cur.end_time || '12:00:00');

    if (`${eDate} ${eTime}` <= `${sDate} ${sTime}`) {
      await conn.rollback();
      return res.status(400).json({ error: 'Thời điểm trả xe phải sau thời điểm nhận xe' });
    }

    const conflicting = await checkMotorbikeConflict(
      conn, cur.motorbike_id, `${sDate} ${sTime}`, `${eDate} ${eTime}`, motorbikeRentalId
    );
    if (conflicting) {
      await conn.rollback();
      return res.status(400).json({ error: 'Xe máy đã được đặt trong khoảng thời gian này' });
    }

    const perDay = pricePerDay !== undefined ? Number(pricePerDay) : Number(cur.price_per_day);
    const total = clientTotal !== undefined && clientTotal !== null && Number(clientTotal) > 0
      ? Math.round(Number(clientTotal))
      : Math.round(perDay * rentalDays(sDate, eDate));

    await conn.execute(
      `UPDATE booking_motorbikes
       SET start_date = ?, end_date = ?, start_time = ?, end_time = ?, price_per_day = ?, total_amount = ?
       WHERE id = ? AND booking_id = ?`,
      [sDate, eDate, sTime, eTime, perDay, total, motorbikeRentalId, bookingId]
    );
    await conn.commit();

    await recalculateTotal(bookingId);
    triggerCalendarBackup();
    res.json({
      id: motorbikeRentalId, start_date: sDate, end_date: eDate,
      start_time: sTime, end_time: eTime, price_per_day: perDay, total_amount: total
    });
  } catch (error) {
    try { await conn.rollback(); } catch {}
    console.error('Update motorbike error:', error);
    res.status(500).json({ error: 'Lỗi cập nhật thuê xe' });
  } finally {
    conn.release();
  }
}


async function removeMotorbike(req, res) {
  try {
    const { id: bookingId, motorbikeRentalId } = req.params;
    const result = await query(
      'DELETE FROM booking_motorbikes WHERE id = ? AND booking_id = ?',
      [motorbikeRentalId, bookingId]
    );
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Không tìm thấy thuê xe' });
    await recalculateTotal(bookingId);
    triggerCalendarBackup();
    res.json({ message: 'Xóa thành công' });
  } catch (error) {
    console.error('Remove motorbike error:', error);
    res.status(500).json({ error: 'Lỗi xóa thuê xe' });
  }
}

// ============ Surcharges ============
async function addSurcharge(req, res) {
  try {
    const { id: bookingId } = req.params;
    const { description, amount } = req.body;

    // Guard: don't allow silent addition to closed bookings
    const b = await query('SELECT status FROM bookings WHERE id = ?', [bookingId]);
    if (b.length === 0) return res.status(404).json({ error: 'Không tìm thấy booking' });
    if (['cancelled', 'checked_out'].includes(b[0].status)) {
      return res.status(400).json({ error: 'Không thể thêm phụ thu cho booking đã đóng' });
    }

    const id = uuidv4();
    await query(
      'INSERT INTO surcharges (id, booking_id, description, amount) VALUES (?, ?, ?, ?)',
      [id, bookingId, description, amount]
    );
    await recalculateTotal(bookingId);
    triggerCalendarBackup();
    res.status(201).json({ id, booking_id: bookingId, description, amount });
  } catch (error) {
    console.error('Add surcharge error:', error);
    res.status(500).json({ error: 'Lỗi thêm phụ thu' });
  }
}

async function removeSurcharge(req, res) {
  try {
    const { id: bookingId, surchargeId } = req.params;
    const result = await query(
      'DELETE FROM surcharges WHERE id = ? AND booking_id = ?',
      [surchargeId, bookingId]
    );
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Không tìm thấy phụ thu' });
    await recalculateTotal(bookingId);
    triggerCalendarBackup();
    res.json({ message: 'Xóa thành công' });
  } catch (error) {
    console.error('Remove surcharge error:', error);
    res.status(500).json({ error: 'Lỗi xóa phụ thu' });
  }
}

// Helper: Recalculate booking total (guards cancelled/checked_out bookings)
async function recalculateTotal(bookingId) {
  const booking = await query('SELECT room_price, status FROM bookings WHERE id = ?', [bookingId]);
  if (booking.length === 0) return;
  // Don't silently modify totals of closed bookings
  if (booking[0].status === 'cancelled') return;

  const mainRoomTotal = Number(booking[0].room_price) || 0;
  const additionalRoomsTotal = await query(
    'SELECT COALESCE(SUM(room_price), 0) as total FROM booking_rooms WHERE booking_id = ?', [bookingId]
  );
  const motorbikeTotal = await query(
    'SELECT COALESCE(SUM(total_amount), 0) as total FROM booking_motorbikes WHERE booking_id = ?', [bookingId]
  );
  const surchargeTotal = await query(
    'SELECT COALESCE(SUM(amount), 0) as total FROM surcharges WHERE booking_id = ?', [bookingId]
  );

  // Single Math.round on the final sum to avoid cumulative rounding drift
  const totalAmount = Math.round(
    mainRoomTotal + Number(additionalRoomsTotal[0].total) + Number(motorbikeTotal[0].total) + Number(surchargeTotal[0].total)
  );
  await query('UPDATE bookings SET total_amount = ? WHERE id = ?', [totalAmount, bookingId]);
}

// ============ Multi-room booking ============
async function addRoom(req, res) {
  const { id: bookingId } = req.params;
  const {
    roomId, roomPrice,
    checkInDate, checkOutDate, checkInTime, checkOutTime,
  } = req.body;


  const conn = await getConnection();
  try {
    await conn.beginTransaction();

    const [bookingRes] = await conn.execute(
      'SELECT check_in_date, check_out_date, check_in_time, check_out_time, status FROM bookings WHERE id = ? FOR UPDATE', [bookingId]
    );
    if (bookingRes.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Không tìm thấy booking' });
    }
    const { check_in_date, check_out_date, check_in_time, check_out_time, status } = bookingRes[0];
    if (['cancelled', 'checked_out'].includes(status)) {
      await conn.rollback();
      return res.status(400).json({ error: 'Không thể thêm phòng cho booking đã đóng' });
    }

    // Phòng phụ có thể có ngày/giờ riêng (linh hoạt); nếu không truyền -> theo booking chính
    const sDate = checkInDate || formatDateString(check_in_date);
    const eDate = checkOutDate || formatDateString(check_out_date);
    const sTime = normTime(checkInTime, normTime(check_in_time, '14:00:00'));
    const eTime = normTime(checkOutTime, normTime(check_out_time, '12:00:00'));
    if (`${eDate} ${eTime}` <= `${sDate} ${sTime}`) {
      await conn.rollback();
      return res.status(400).json({ error: 'Thời điểm trả phòng phải sau thời điểm nhận phòng' });
    }

    const conflict = await checkRoomConflictInTx(
      conn, roomId, sDate, eDate, bookingId, sTime, eTime
    );
    if (conflict.conflict) {
      await conn.rollback();
      return res.status(409).json({
        error: conflict.source === 'internal'
          ? `Phòng đã được đặt bởi "${conflict.guestName}" trong khoảng này`
          : `Phòng bị chặn bởi ${conflict.source}`
      });
    }

    const id = uuidv4();
    await conn.execute(
      `INSERT INTO booking_rooms (id, booking_id, room_id, room_price,
        check_in_date, check_out_date, check_in_time, check_out_time)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, bookingId, roomId, roomPrice || 0, sDate, eDate, sTime, eTime]
    );
    await conn.commit();

    await recalculateTotal(bookingId);
    triggerCalendarBackup();
    res.status(201).json({
      id, booking_id: bookingId, room_id: roomId, room_price: roomPrice || 0,
      check_in_date: sDate, check_out_date: eDate, check_in_time: sTime, check_out_time: eTime,
    });

  } catch (error) {
    try { await conn.rollback(); } catch {}
    console.error('Add room error:', error);
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: 'Phòng này đã được thêm vào booking' });
    }
    res.status(500).json({ error: 'Lỗi thêm phòng' });
  } finally {
    conn.release();
  }
}

async function removeRoom(req, res) {
  try {
    const { id: bookingId, roomId } = req.params;
    const result = await query(
      'DELETE FROM booking_rooms WHERE id = ? AND booking_id = ?', [roomId, bookingId]
    );
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Không tìm thấy phòng trong booking' });
    await recalculateTotal(bookingId);
    triggerCalendarBackup();
    res.json({ message: 'Xóa phòng thành công' });
  } catch (error) {
    console.error('Remove room error:', error);
    res.status(500).json({ error: 'Lỗi xóa phòng' });
  }
}

// Cập nhật giá và/hoặc ngày-giờ linh hoạt của phòng phụ
async function updateRoomPrice(req, res) {
  const { id: bookingId, roomId } = req.params;
  const { roomPrice, checkInDate, checkOutDate, checkInTime, checkOutTime } = req.body;

  const conn = await getConnection();
  try {
    await conn.beginTransaction();

    const [bRows] = await conn.execute(
      'SELECT check_in_date, check_out_date, check_in_time, check_out_time, status FROM bookings WHERE id = ? FOR UPDATE',
      [bookingId]
    );
    if (bRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Không tìm thấy booking' });
    }
    if (bRows[0].status === 'cancelled') {
      await conn.rollback();
      return res.status(400).json({ error: 'Không thể sửa booking đã hủy' });
    }

    const [rows] = await conn.execute(
      'SELECT * FROM booking_rooms WHERE id = ? AND booking_id = ? FOR UPDATE',
      [roomId, bookingId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Không tìm thấy phòng trong booking' });
    }
    const cur = rows[0];

    const sDate = checkInDate || formatDateString(cur.check_in_date) || formatDateString(bRows[0].check_in_date);
    const eDate = checkOutDate || formatDateString(cur.check_out_date) || formatDateString(bRows[0].check_out_date);
    const sTime = normTime(checkInTime, normTime(cur.check_in_time, normTime(bRows[0].check_in_time, '14:00:00')));
    const eTime = normTime(checkOutTime, normTime(cur.check_out_time, normTime(bRows[0].check_out_time, '12:00:00')));

    if (`${eDate} ${eTime}` <= `${sDate} ${sTime}`) {
      await conn.rollback();
      return res.status(400).json({ error: 'Thời điểm trả phòng phải sau thời điểm nhận phòng' });
    }

    const datesChanged =
      checkInDate !== undefined || checkOutDate !== undefined ||
      checkInTime !== undefined || checkOutTime !== undefined;

    if (datesChanged) {
      const conflict = await checkRoomConflictInTx(
        conn, cur.room_id, sDate, eDate, bookingId, sTime, eTime
      );
      if (conflict.conflict) {
        await conn.rollback();
        return res.status(409).json({
          error: conflict.source === 'internal'
            ? `Phòng đã được đặt bởi "${conflict.guestName}" trong khoảng này`
            : `Phòng bị chặn bởi ${conflict.source}`
        });
      }
    }

    const price = roomPrice !== undefined && roomPrice !== null
      ? Math.round(Number(roomPrice) || 0)
      : Math.round(Number(cur.room_price) || 0);

    await conn.execute(
      `UPDATE booking_rooms
       SET room_price = ?, check_in_date = ?, check_out_date = ?, check_in_time = ?, check_out_time = ?
       WHERE id = ? AND booking_id = ?`,
      [price, sDate, eDate, sTime, eTime, roomId, bookingId]
    );
    await conn.commit();

    await recalculateTotal(bookingId);
    triggerCalendarBackup();
    res.json({
      message: 'Cập nhật phòng bổ sung thành công',
      id: roomId, room_price: price,
      check_in_date: sDate, check_out_date: eDate,
      check_in_time: sTime, check_out_time: eTime,
    });

  } catch (error) {
    try { await conn.rollback(); } catch {}
    console.error('Update additional room error:', error);
    res.status(500).json({ error: 'Lỗi cập nhật phòng bổ sung' });
  } finally {
    conn.release();
  }
}


async function getBookingRooms(req, res) {
  try {
    const { id: bookingId } = req.params;
    const rooms = await query(
      `SELECT br.*, r.room_number, rt.name as room_type_name, rt.base_price
       FROM booking_rooms br
       LEFT JOIN rooms r ON br.room_id = r.id
       LEFT JOIN room_types rt ON r.room_type_id = rt.id
       WHERE br.booking_id = ?`, [bookingId]
    );
    res.json(rooms);
  } catch (error) {
    console.error('Get booking rooms error:', error);
    res.status(500).json({ error: 'Lỗi lấy danh sách phòng' });
  }
}

async function updateGuestPhone(req, res) {
  try {
    const { id: bookingId } = req.params;
    const { guestPhone } = req.body;
    if (!guestPhone || typeof guestPhone !== 'string' || !guestPhone.trim()) {
      return res.status(400).json({ error: 'Số điện thoại không hợp lệ' });
    }
    const phoneRegex = /^[\d\s\-\+\(\)]{7,}$/;
    if (!phoneRegex.test(guestPhone.trim())) {
      return res.status(400).json({ error: 'Định dạng số điện thoại không hợp lệ' });
    }
    const result = await query(
      'UPDATE bookings SET guest_phone = ?, manual_edited = 1 WHERE id = ?', [guestPhone.trim(), bookingId]
    );
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Không tìm thấy booking' });
    triggerCalendarBackup();
    res.json({ message: 'Cập nhật số điện thoại thành công' });
  } catch (error) {
    console.error('Update guest phone error:', error);
    res.status(500).json({ error: 'Lỗi cập nhật số điện thoại' });
  }
}

module.exports = {
  getAll,
  getById,
  create,
  createCombo,
  update,

  delete: deleteBooking,
  checkIn,
  checkOut,
  earlyCheckout,
  addMotorbike,
  updateMotorbike,
  removeMotorbike,
  addSurcharge,
  removeSurcharge,
  addRoom,
  removeRoom,
  updateRoomPrice,
  updateRoom: updateRoomPrice,
  getBookingRooms,
  updateGuestPhone,
};
