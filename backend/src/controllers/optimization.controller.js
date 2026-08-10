const { query } = require('../config/database');

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}
function daysBetween(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1)) / 86400000);
}
function fmt(d) {
  if (!d) return null;
  if (typeof d === 'string') return d.substring(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Phân nhóm phòng: cùng loại phòng VÀ cùng "họ" số phòng (có chữ T / không có T)
function roomFamily(roomNumber) {
  const rn = String(roomNumber || '').toUpperCase();
  return /T/.test(rn) ? 'T' : 'STD';
}

// Gợi ý tối ưu phòng: nhóm theo room_type, xếp lại để giảm fragmentation.
// Chỉ đề xuất — không tự đổi.
async function getSuggestions(req, res) {
  try {
    const today = fmt(new Date());
    const horizonEnd = addDays(today, 60);

    const [rooms, bookings, occupied] = await Promise.all([
      query(`SELECT r.id, r.room_number, r.room_type_id, r.status,
                    rt.name AS room_type_name
             FROM rooms r
             LEFT JOIN room_types rt ON r.room_type_id = rt.id
             WHERE r.status = 'available'`),
      query(`SELECT b.id, b.room_id, b.guest_name, b.check_in_date, b.check_out_date,
                    b.status, b.room_locked, r.room_number, r.room_type_id,
                    rt.name AS room_type_name
             FROM bookings b
             LEFT JOIN rooms r ON b.room_id = r.id
             LEFT JOIN room_types rt ON r.room_type_id = rt.id
             WHERE b.status IN ('pending', 'checked_in')
               AND b.room_id IS NOT NULL
               AND b.check_out_date >= ?
               AND b.check_in_date <= ?`, [today, horizonEnd]),
    ]);

    // Nhóm phòng và booking theo room_type_id (bỏ qua NULL type)
    const byType = new Map();
    const roomGroupKey = new Map(); // roomId -> group key
    for (const r of rooms) {
      if (!r.room_type_id) continue;
      const family = roomFamily(r.room_number);
      const key = `${r.room_type_id}|${family}`;
      roomGroupKey.set(String(r.id), key);
      if (!byType.has(key)) {
        byType.set(key, {
          typeId: key,
          typeName: `${r.room_type_name || 'Không xác định'}${family === 'T' ? ' (phòng T)' : ''}`,
          rooms: [],
          bookings: [],
          blocked: [],
        });
      }
      byType.get(key).rooms.push(r);
    }
    for (const b of bookings) {
      const key = roomGroupKey.get(String(b.room_id));
      if (!key || !byType.has(key)) continue;
      byType.get(key).bookings.push({
        ...b,
        check_in_date: fmt(b.check_in_date),
        check_out_date: fmt(b.check_out_date),
        room_locked: Number(b.room_locked) === 1,
      });
    }
    // Phòng phụ (booking_rooms) + lịch OTA: coi như phòng đã bị chiếm, không được xếp đè
    for (const o of occupied) {
      const key = roomGroupKey.get(String(o.room_id));
      if (!key || !byType.has(key)) continue;
      byType.get(key).blocked.push({
        room_id: o.room_id,
        check_in_date: fmt(o.check_in_date),
        check_out_date: fmt(o.check_out_date),
      });
    }

    const groups = [];
    for (const g of byType.values()) {
      if (g.rooms.length < 2 || g.bookings.length < 2) continue;

      // Sắp xếp booking theo check-in
      const sorted = [...g.bookings].sort((a, b) =>
        a.check_in_date.localeCompare(b.check_in_date)
      );

      // Xếp lại greedy: mỗi booking chọn phòng có ngày trống trước đó nhỏ nhất (gap 0 = liền kề)
      const roomAssignments = new Map(); // roomId -> [bookings]
      g.rooms.forEach((r) => roomAssignments.set(r.id, []));

      for (const b of sorted) {
        // Nếu booking bị khóa, giữ nguyên phòng gốc
        if (b.room_locked) {
          if (roomAssignments.has(b.room_id)) {
            roomAssignments.get(b.room_id).push(b);
          }
          continue;
        }
        let best = null;
        let bestGap = Infinity;
        const blockedFor = (roomId) =>
          g.blocked.some(
            (x) =>
              String(x.room_id) === String(roomId) &&
              x.check_in_date < b.check_out_date &&
              x.check_out_date > b.check_in_date
          );
        for (const r of g.rooms) {
          if (String(r.id) !== String(b.room_id) && blockedFor(r.id)) continue; // phòng phụ/OTA đang giữ
          const list = roomAssignments.get(r.id);
          const last = list[list.length - 1];
          if (last && last.check_out_date > b.check_in_date) continue; // conflict
          const gap = last ? daysBetween(last.check_out_date, b.check_in_date) : 999;
          if (gap < bestGap) {
            bestGap = gap;
            best = r;
          }
        }
        if (best) roomAssignments.get(best.id).push(b);
      }

      // Đếm số ngày trống xen kẽ hiện tại vs. đề xuất
      function countFragments(assignMap) {
        let frags = 0;
        for (const list of assignMap.values()) {
          const s = [...list].sort((a, b) => a.check_in_date.localeCompare(b.check_in_date));
          for (let i = 1; i < s.length; i++) {
            const gap = daysBetween(s[i - 1].check_out_date, s[i].check_in_date);
            if (gap >= 1 && gap <= 3) frags += 1;
          }
        }
        return frags;
      }

      const currentMap = new Map();
      g.rooms.forEach((r) => currentMap.set(r.id, []));
      for (const b of sorted) {
        if (currentMap.has(b.room_id)) currentMap.get(b.room_id).push(b);
      }

      const currentFrags = countFragments(currentMap);
      const suggestedFrags = countFragments(roomAssignments);

      // Danh sách các thay đổi cần thực hiện + lý do
      const moves = [];
      for (const [roomId, list] of roomAssignments.entries()) {
        const sortedList = [...list].sort((a, b) => a.check_in_date.localeCompare(b.check_in_date));
        for (let i = 0; i < sortedList.length; i++) {
          const b = sortedList[i];
          if (b.room_id === roomId) continue;
          const newRoom = g.rooms.find((r) => r.id === roomId);
          const oldRoom = g.rooms.find((r) => r.id === b.room_id);

          // Lý do: khoảng cách với booking liền kề trên phòng mới
          const prev = sortedList[i - 1];
          const next = sortedList[i + 1];
          const reasons = [];
          if (prev) {
            const gap = daysBetween(prev.check_out_date, b.check_in_date);
            if (gap === 0) reasons.push(`nối liền check-out của ${prev.guest_name} (${fmt(prev.check_out_date)})`);
            else if (gap <= 3) reasons.push(`chỉ cách ${gap} ngày sau ${prev.guest_name}`);
          }
          if (next) {
            const gap = daysBetween(b.check_out_date, next.check_in_date);
            if (gap === 0) reasons.push(`nối liền check-in của ${next.guest_name} (${fmt(next.check_in_date)})`);
            else if (gap <= 3) reasons.push(`chỉ cách ${gap} ngày trước ${next.guest_name}`);
          }
          if (reasons.length === 0) {
            reasons.push(`giải phóng phòng ${oldRoom?.room_number || ''} cho booking khác dễ ghép hơn`);
          }

          moves.push({
            booking_id: b.id,
            guest_name: b.guest_name,
            check_in_date: b.check_in_date,
            check_out_date: b.check_out_date,
            from_room_id: b.room_id,
            from_room_number: oldRoom?.room_number || b.room_number,
            to_room_id: roomId,
            to_room_number: newRoom?.room_number,
            reason: `Chuyển sang phòng ${newRoom?.room_number} vì ${reasons.join('; ')}.`,
          });
        }
      }

      // Tính "moves per guest" cho hiện tại (không có combo split thì =1 mỗi booking)
      const improvement = currentFrags - suggestedFrags;
      if (moves.length === 0 && improvement <= 0) continue; // đã tối ưu

      groups.push({
        typeId: g.typeId,
        typeName: g.typeName,
        roomCount: g.rooms.length,
        bookingCount: g.bookings.length,
        currentFragments: currentFrags,
        suggestedFragments: suggestedFrags,
        improvement,
        moves,
      });
    }

    // Sắp xếp: cải thiện lớn nhất lên đầu
    groups.sort((a, b) => b.improvement - a.improvement || b.moves.length - a.moves.length);

    res.json({
      generated_at: new Date().toISOString(),
      horizon_days: 60,
      groups,
    });
  } catch (err) {
    console.error('optimization suggestions error:', err);
    res.status(500).json({ error: 'Lỗi tính toán tối ưu phòng' });
  }
}

// Áp dụng 1 đề xuất: đổi room_id của booking sau khi kiểm tra xung đột.
async function applyMove(req, res) {
  const { booking_id, to_room_id } = req.body || {};
  if (!booking_id || !to_room_id) {
    return res.status(400).json({ error: 'Thiếu booking_id hoặc to_room_id' });
  }
  try {
    const [rows] = await Promise.all([
      query(
        `SELECT id, room_id, check_in_date, check_out_date, status, room_locked
         FROM bookings WHERE id = ? LIMIT 1`,
        [booking_id]
      ),
    ]);
    const booking = rows[0];
    if (!booking) return res.status(404).json({ error: 'Không tìm thấy booking' });
    if (Number(booking.room_locked) === 1) {
      return res.status(423).json({ error: 'Phòng đã bị khóa (yêu cầu của khách)' });
    }
    if (booking.status === 'cancelled' || booking.status === 'checked_out') {
      return res.status(400).json({ error: 'Booking không còn hoạt động' });
    }
    // Chỉ cho đổi sang phòng cùng loại và cùng "họ" số phòng (T ↔ T, thường ↔ thường)
    const roomPair = await query(
      `SELECT id, room_number, room_type_id FROM rooms WHERE id IN (?, ?)`,
      [booking.room_id, to_room_id]
    );
    const fromRoom = roomPair.find((r) => String(r.id) === String(booking.room_id));
    const toRoom = roomPair.find((r) => String(r.id) === String(to_room_id));
    if (!toRoom) return res.status(404).json({ error: 'Không tìm thấy phòng đích' });
    if (fromRoom) {
      if (String(fromRoom.room_type_id) !== String(toRoom.room_type_id)) {
        return res.status(400).json({ error: 'Chỉ được đổi sang phòng cùng loại' });
      }
      if (roomFamily(fromRoom.room_number) !== roomFamily(toRoom.room_number)) {
        return res.status(400).json({ error: 'Chỉ được đổi giữa các phòng cùng nhóm (T ↔ T)' });
      }
    }

    const ci = fmt(booking.check_in_date);
    const co = fmt(booking.check_out_date);

    // Kiểm tra xung đột trên phòng đích: bookings chính, booking_rooms phụ, external_bookings
    const conflicts = await query(
      `SELECT id FROM bookings
        WHERE id <> ? AND room_id = ? AND status IN ('pending','checked_in')
          AND check_in_date < ? AND check_out_date > ?
        UNION
       SELECT br.booking_id AS id FROM booking_rooms br
        JOIN bookings b2 ON br.booking_id = b2.id
        WHERE br.room_id = ? AND b2.id <> ? AND b2.status IN ('pending','checked_in')
          AND b2.check_in_date < ? AND b2.check_out_date > ?
        UNION
       SELECT id FROM external_bookings
        WHERE room_id = ? AND check_in_date < ? AND check_out_date > ?
        LIMIT 1`,
      [booking_id, to_room_id, co, ci, to_room_id, booking_id, co, ci, to_room_id, co, ci]
    );
    if (conflicts.length > 0) {
      return res.status(409).json({ error: 'Phòng đích đã có lịch trong khoảng ngày này' });
    }

    await query(`UPDATE bookings SET room_id = ?, updated_at = NOW() WHERE id = ?`, [to_room_id, booking_id]);
    res.json({ success: true });
  } catch (err) {
    console.error('applyMove error:', err);
    res.status(500).json({ error: 'Lỗi áp dụng đề xuất' });
  }
}

module.exports = { getSuggestions, applyMove };
