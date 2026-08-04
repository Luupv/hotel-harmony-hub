import { formatLocalDateString } from '@/lib/pricing';

export interface CalendarStay {
  check_in_date: string;
  check_out_date: string;
  check_in_time?: string | null;
  check_out_time?: string | null;
}

const timePart = (value: string | null | undefined, fallback: string) =>
  value ? String(value).slice(0, 5) : fallback;

export function addOneDay(dateStr: string) {
  const [year, month, day] = dateStr.split('-').map(Number);
  return formatLocalDateString(new Date(year, month - 1, day + 1));
}

/** An overview-calendar cell represents the standard stay 14:00 D → 11:00 D+1. */
export function bookingBlocksCalendarNight(booking: CalendarStay, dateStr: string) {
  const stayStart = `${dateStr} 14:00`;
  const stayEnd = `${addOneDay(dateStr)} 11:00`;
  const bookingStart = `${booking.check_in_date} ${timePart(booking.check_in_time, '14:00')}`;
  const bookingEnd = `${booking.check_out_date} ${timePart(booking.check_out_time, '11:00')}`;
  return bookingStart < stayEnd && bookingEnd > stayStart;
}