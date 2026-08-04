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

/** An overview-calendar cell represents the standard stay 14:00 D → 11:00 D+1. */
export function bookingBlocksCalendarNight(booking: CalendarStay, dateStr: string) {
  const stayStart = `${dateStr} 14:00`;
  const stayEnd = `${addOneDay(dateStr)} 11:00`;
  const bookingStart = `${datePart(booking.check_in_date)} ${timePart(booking.check_in_time, '14:00')}`;
  const bookingEnd = `${datePart(booking.check_out_date)} ${timePart(booking.check_out_time, '11:00')}`;
  return bookingStart < stayEnd && bookingEnd > stayStart;
}