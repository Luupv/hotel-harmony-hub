import { formatLocalDateString } from '@/lib/pricing';

export interface CalendarStay {
  check_in_date: string;
  check_out_date: string;
  check_in_time?: string | null;
  check_out_time?: string | null;
}

const timePart = (value: unknown, fallback: string) => {
  if (!value) return fallback;
  const raw = String(value);
  // Chấp nhận "02:00", "02:00:00", "1970-01-01T02:00:00.000Z"
  const m = raw.match(/(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : fallback;
};

const datePart = (value: unknown) => String(value ?? '').slice(0, 10);

export function addOneDay(dateStr: string) {
  const [year, month, day] = dateStr.split('-').map(Number);
  return formatLocalDateString(new Date(year, month - 1, day + 1));
}

/** An overview-calendar cell represents the standard stay 14:00 D → 12:00 D+1. */
export function bookingBlocksCalendarNight(booking: CalendarStay, dateStr: string) {
  const stayStart = `${dateStr} 14:00`;
  const stayEnd = `${addOneDay(dateStr)} 12:00`;
  const bookingStart = `${datePart(booking.check_in_date)} ${timePart(booking.check_in_time, '14:00')}`;
  const bookingEnd = `${datePart(booking.check_out_date)} ${timePart(booking.check_out_time, '12:00')}`;
  return bookingStart < stayEnd && bookingEnd > stayStart;
}
/** Giờ trả phòng tiêu chuẩn. Sau mốc này coi là "trả trễ". */
export const STANDARD_CHECK_OUT = '12:00';
/** Giờ nhận phòng tiêu chuẩn. Trước mốc này coi là "nhận sớm". */
export const STANDARD_CHECK_IN = '14:00';

const hhmmOf = (value: unknown, fallback: string) => timePart(value, fallback);

/**
 * Booking có trả phòng trễ (sau 12:00) đúng vào ngày `dateStr` không?
 * Đêm dateStr → dateStr+1 vì thế bị chiếm một phần dù khách đã rời trong ngày.
 */
export function isLateCheckOutOnDate(booking: CalendarStay, dateStr: string) {
  if (datePart(booking.check_out_date) !== dateStr) return false;
  return hhmmOf(booking.check_out_time, STANDARD_CHECK_OUT) > STANDARD_CHECK_OUT;
}

/**
 * Booking có nhận phòng sớm (trước 14:00) đúng vào ngày `dateStr` không?
 * Khi đó đêm trước (dateStr-1 → dateStr) cũng bị chiếm một phần.
 */
export function isEarlyCheckInOnDate(booking: CalendarStay, dateStr: string) {
  if (datePart(booking.check_in_date) !== dateStr) return false;
  return hhmmOf(booking.check_in_time, STANDARD_CHECK_IN) < STANDARD_CHECK_IN;
}

export function checkOutTimeOf(booking: CalendarStay) {
  return hhmmOf(booking.check_out_time, STANDARD_CHECK_OUT);
}

export function checkInTimeOf(booking: CalendarStay) {
  return hhmmOf(booking.check_in_time, STANDARD_CHECK_IN);
}

