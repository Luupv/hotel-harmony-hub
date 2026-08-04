import { describe, expect, it } from 'vitest';
import { bookingBlocksCalendarNight } from '@/lib/calendarAvailability';

const booking = {
  check_in_date: '2026-08-07',
  check_in_time: '04:00:00',
  check_out_date: '2026-08-08',
  check_out_time: '21:00:00',
};

describe('overview calendar boundary availability', () => {
  it.each([1, 2, 3])('blocks both adjacent nights on verification run %s', () => {
    expect(bookingBlocksCalendarNight(booking, '2026-08-06')).toBe(true);
    expect(bookingBlocksCalendarNight(booking, '2026-08-08')).toBe(true);
  });

  it('does not block nights outside the actual datetime overlap', () => {
    expect(bookingBlocksCalendarNight(booking, '2026-08-05')).toBe(false);
    expect(bookingBlocksCalendarNight(booking, '2026-08-09')).toBe(false);
  });
});