/**
 * Gợi ý phòng phù hợp với khoảng ngày booking.
 * - Phòng đơn: 1 phòng trống suốt kỳ. Ưu tiên phòng tạo ít ngày trống nhất
 *   (packing sát các booking đã có) để tránh phân mảnh lịch.
 * - Tổ hợp 2 phòng: phòng A trống [checkIn..split), phòng B trống [split..checkOut).
 *   Ưu tiên combo có ít ngày trống dư sau khi đặt (tối ưu lấp đầy).
 */

export interface SuggestRoom {
  id: string;
  room_number: string;
  room_types?: { name: string; base_price: number } | null;
  room_type?: { name: string; base_price: number } | null;
}

export interface SuggestBooking {
  id: string;
  room_id: string;
  check_in_date: string;
  check_out_date: string;
  status: string;
  check_in_time?: string | null;
  check_out_time?: string | null;
  additional_room_ids?: string[];
}

export interface RoomCombo {
  roomA: SuggestRoom;
  roomB: SuggestRoom;
  splitDate: string;
}

export interface RankedSingle {
  room: SuggestRoom;
  gapDays: number; // tổng ngày trống liền kề bị "cô lập" nếu chọn phòng này
}

function addDaysStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function isBookingActive(b: SuggestBooking) {
  return b.status !== 'cancelled' && b.status !== 'checked_out';
}

function roomBookings(roomId: string, bookings: SuggestBooking[]) {
  return bookings.filter(
    (b) =>
      isBookingActive(b) &&
      (b.room_id === roomId || (b.additional_room_ids || []).includes(roomId))
  );
}

function roomAvailable(
  roomId: string,
  from: string,
  to: string,
  bookings: SuggestBooking[],
  fromTime = '14:00',
  toTime = '11:00'
): boolean {
  if (from >= to) return false;
  const requestedStart = `${from} ${hhmm(fromTime, '14:00')}`;
  const requestedEnd = `${to} ${hhmm(toTime, '11:00')}`;
  return !roomBookings(roomId, bookings).some(
    (b) => {
      const bookedStart = `${b.check_in_date} ${hhmm(b.check_in_time, '14:00')}`;
      const bookedEnd = `${b.check_out_date} ${hhmm(b.check_out_time, '11:00')}`;
      return requestedStart < bookedEnd && requestedEnd > bookedStart;
    }
  );
}

/**
 * Đếm số ngày trống bị "cô lập" (không thể lấp đầy dễ dàng) nếu đặt phòng này
 * cho [from..to). Ta xét khoảng cách tới booking gần nhất trước và sau.
 * Gap 0 = liền kề (tốt nhất), gap 1-2 ngày = khó lấp (điểm phạt cao),
 * gap >= 5 ngày = coi như không ảnh hưởng.
 */
function computeIsolatedGap(
  roomId: string,
  from: string,
  to: string,
  bookings: SuggestBooking[]
): number {
  const rb = roomBookings(roomId, bookings)
    .map((b) => ({ ci: b.check_in_date, co: b.check_out_date }))
    .sort((a, b) => a.ci.localeCompare(b.ci));

  let before = -Infinity as unknown as number;
  let after = Infinity as unknown as number;
  let bestBefore = 999;
  let bestAfter = 999;

  for (const b of rb) {
    if (b.co <= from) {
      // khoảng cách ngày giữa checkout cũ và checkin mới
      const diff = daysBetween(b.co, from);
      if (diff < bestBefore) bestBefore = diff;
    }
    if (b.ci >= to) {
      const diff = daysBetween(to, b.ci);
      if (diff < bestAfter) bestAfter = diff;
    }
  }
  // Chỉ tính là "gap khó lấp" khi 1-3 ngày. Gap 0 = liền kề (thưởng).
  const penalize = (g: number) => {
    if (g === 0) return 0;
    if (g >= 1 && g <= 3) return 4 - g; // 1 ngày = 3 điểm, 2 = 2, 3 = 1
    return 0;
  };
  return penalize(bestBefore) + penalize(bestAfter);
}

function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  const dt1 = new Date(y1, m1 - 1, d1);
  const dt2 = new Date(y2, m2 - 1, d2);
  return Math.round((dt2.getTime() - dt1.getTime()) / 86400000);
}

function enumerateSplitDates(checkIn: string, checkOut: string): string[] {
  const out: string[] = [];
  let cur = addDaysStr(checkIn, 1);
  while (cur < checkOut) {
    out.push(cur);
    cur = addDaysStr(cur, 1);
  }
  return out;
}

export function computeRoomSuggestions(
  rooms: SuggestRoom[],
  bookings: SuggestBooking[],
  checkIn: string,
  checkOut: string,
  opts: { excludeRoomIds?: string[]; maxCombos?: number; checkInTime?: string; checkOutTime?: string } = {}
): { singles: SuggestRoom[]; rankedSingles: RankedSingle[]; combos: RoomCombo[] } {
  if (!checkIn || !checkOut || checkIn >= checkOut) {
    return { singles: [], rankedSingles: [], combos: [] };
  }
  const exclude = new Set(opts.excludeRoomIds || []);
  const candidates = rooms.filter((r) => !exclude.has(r.id));

  const availableSingles = candidates.filter((r) =>
    roomAvailable(r.id, checkIn, checkOut, bookings, opts.checkInTime, opts.checkOutTime)
  );

  // Xếp hạng: gap thấp = tốt hơn (điểm phạt càng nhỏ càng tối ưu)
  const rankedSingles: RankedSingle[] = availableSingles
    .map((room) => ({
      room,
      gapDays: -computeIsolatedGap(room.id, checkIn, checkOut, bookings),
      // gapDays âm nghĩa là "gap khó lấp" bị phạt — càng gần 0 hoặc dương càng tốt.
    }))
    .sort((a, b) => b.gapDays - a.gapDays);

  if (availableSingles.length > 0) {
    return {
      singles: rankedSingles.map((r) => r.room),
      rankedSingles,
      combos: [],
    };
  }

  const splits = enumerateSplitDates(checkIn, checkOut);
  const scored: Array<{ combo: RoomCombo; score: number }> = [];
  const seen = new Set<string>();
  const maxCombos = opts.maxCombos ?? 6;
  const mid = splits[Math.floor(splits.length / 2)] || checkIn;

  for (const rA of candidates) {
    for (const split of splits) {
      if (!roomAvailable(rA.id, checkIn, split, bookings, opts.checkInTime, '11:00')) continue;
      for (const rB of candidates) {
        if (rB.id === rA.id) continue;
        if (!roomAvailable(rB.id, split, checkOut, bookings, '14:00', opts.checkOutTime)) continue;
        const key = `${rA.id}|${rB.id}|${split}`;
        if (seen.has(key)) continue;
        seen.add(key);
        // Điểm: gap của cả 2 phòng + độ lệch khỏi giữa kỳ
        const gapA = computeIsolatedGap(rA.id, checkIn, split, bookings);
        const gapB = computeIsolatedGap(rB.id, split, checkOut, bookings);
        const midDiff = Math.abs(daysBetween(mid, split));
        const score = gapA + gapB + midDiff * 0.5;
        scored.push({ combo: { roomA: rA, roomB: rB, splitDate: split }, score });
      }
    }
  }

  scored.sort((a, b) => a.score - b.score);
  return { singles: [], rankedSingles: [], combos: scored.slice(0, maxCombos).map((s) => s.combo) };
}

/* ==========================================================================
 * Gợi ý theo GIỜ LINH HOẠT
 * Khi không còn phòng trống theo giờ mặc định, tìm phòng chỉ vướng ở
 * "ranh giới ngày": khách trước trả muộn hơn giờ nhận mong muốn, hoặc
 * khách sau nhận sớm hơn giờ trả mong muốn. Những phòng này vẫn dùng được
 * nếu khách trước trả sớm / khách sau nhận trễ.
 * ========================================================================== */

export interface FlexBooking extends SuggestBooking {
  check_in_time?: string | null;
  check_out_time?: string | null;
  guest_name?: string | null;
}

export interface FlexSuggestion {
  room: SuggestRoom;
  reasons: string[];
}

function hhmm(t?: string | null, fallback = '00:00'): string {
  if (!t) return fallback;
  return String(t).slice(0, 5);
}

/** Các mốc vận hành dùng để cảnh báo khi hai booking nối nhau cùng ngày. */
export const EARLY_CHECK_IN_LIMIT = '12:00';
export const LATE_CHECK_OUT_LIMIT = '11:00';

function fmtDay(d: string) {
  const [y, m, dd] = d.split('-');
  return `${dd}/${m}/${y}`;
}

/**
 * @param checkInTime giờ nhận mong muốn (HH:mm)
 * @param checkOutTime giờ trả mong muốn (HH:mm)
 */
export function computeFlexibleSuggestions(
  rooms: SuggestRoom[],
  bookings: FlexBooking[],
  checkIn: string,
  checkOut: string,
  checkInTime: string,
  checkOutTime: string,
  opts: { excludeRoomIds?: string[]; max?: number } = {}
): FlexSuggestion[] {
  if (!checkIn || !checkOut || checkIn >= checkOut) return [];
  const exclude = new Set(opts.excludeRoomIds || []);
  const wantIn = hhmm(checkInTime, '14:00');
  const wantOut = hhmm(checkOutTime, '11:00');
  const isEarlyCheckIn = wantIn < EARLY_CHECK_IN_LIMIT;
  const isLateCheckOut = wantOut > LATE_CHECK_OUT_LIMIT;
  const out: FlexSuggestion[] = [];

  for (const room of rooms) {
    if (exclude.has(room.id)) continue;
    const rb = roomBookings(room.id, bookings) as FlexBooking[];

    // Vướng thật sự (chồng ngày) → bỏ qua
    const hardConflict = rb.some((b) => checkIn < b.check_out_date && checkOut > b.check_in_date);
    if (hardConflict) continue;

    const reasons: string[] = [];
    for (const b of rb) {
      // Khách trước trả đúng ngày mình nhận
      if (b.check_out_date === checkIn) {
        const bOut = hhmm(b.check_out_time, '11:00');
        const previousGuestChecksOutLate = bOut > LATE_CHECK_OUT_LIMIT;
        if (isEarlyCheckIn || previousGuestChecksOutLate || bOut > wantIn) {
          reasons.push(
            `Cùng ngày ${fmtDay(checkIn)}: khách trước (${b.guest_name || 'đang ở'}) trả ${bOut}, khách mới nhận ${wantIn}. ` +
              (bOut > wantIn
                ? `Giờ đang chồng nhau, cần khách trước trả sớm hoặc khách mới nhận trễ.`
                : `Cần xác nhận đủ thời gian dọn phòng giữa hai lượt.`)
          );
        }
      }
      // Khách sau nhận đúng ngày mình trả
      if (b.check_in_date === checkOut) {
        const bIn = hhmm(b.check_in_time, '14:00');
        const nextGuestChecksInEarly = bIn < EARLY_CHECK_IN_LIMIT;
        if (isLateCheckOut || nextGuestChecksInEarly || bIn < wantOut) {
          reasons.push(
            `Cùng ngày ${fmtDay(checkOut)}: khách hiện tại trả ${wantOut}, khách sau (${b.guest_name || 'đã đặt'}) nhận ${bIn}. ` +
              (bIn < wantOut
                ? `Giờ đang chồng nhau, cần khách hiện tại trả sớm hoặc khách sau nhận trễ.`
                : `Khách sau nhận sớm / khách hiện tại trả trễ, cần xác nhận đủ thời gian dọn phòng.`)
          );
        }
      }
    }

    if (reasons.length > 0) out.push({ room, reasons });
  }

  return out.slice(0, opts.max ?? 8);
}

