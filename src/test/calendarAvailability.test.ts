import { describe, expect, it } from 'vitest';
import { bookingBlocksCalendarNight, isEarlyCheckInOnDate, checkInTimeOf } from '@/lib/calendarAvailability';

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
describe('ca thực tế: nhận 02:00 ngày 05, trả 23:00 ngày 06', () => {
  const booking = {
    check_in_date: '2026-08-05',
    check_out_date: '2026-08-06',
    check_in_time: '02:00:00',
    check_out_time: '23:00:00',
  };

  it('chặn đêm 04→05 (khách vào lúc 02:00 ngày 05)', () => {
    expect(bookingBlocksCalendarNight(booking, '2026-08-04')).toBe(true);
  });

  it('chặn đêm 05→06 và đêm 06→07 (trả 23:00 ngày 06)', () => {
    expect(bookingBlocksCalendarNight(booking, '2026-08-05')).toBe(true);
    expect(bookingBlocksCalendarNight(booking, '2026-08-06')).toBe(true);
  });

  it('không chặn đêm 03→04 và 07→08', () => {
    expect(bookingBlocksCalendarNight(booking, '2026-08-03')).toBe(false);
    expect(bookingBlocksCalendarNight(booking, '2026-08-07')).toBe(false);
  });

  it('vẫn đúng khi API trả ngày dạng ISO và giờ dạng datetime', () => {
    const iso = {
      check_in_date: '2026-08-05T00:00:00.000Z',
      check_out_date: '2026-08-06T00:00:00.000Z',
      check_in_time: '1970-01-01T02:00:00.000Z',
      check_out_time: '1970-01-01T23:00:00.000Z',
    } as any;
    expect(bookingBlocksCalendarNight(iso, '2026-08-04')).toBe(true);
  });

  it('nếu DB thiếu giờ (null) thì chỉ chặn đêm 05→06', () => {
    const noTime = { check_in_date: '2026-08-05', check_out_date: '2026-08-06' };
    expect(bookingBlocksCalendarNight(noTime, '2026-08-04')).toBe(false);
    expect(bookingBlocksCalendarNight(noTime, '2026-08-05')).toBe(true);
  });
});

describe('cảnh báo nhận sớm / trả trễ', () => {
  const b = { check_in_date: '2026-08-05', check_out_date: '2026-08-06', check_in_time: '02:00:00', check_out_time: '23:00:00' };
  it('đánh dấu nhận sớm đúng ngày check-in', () => {
    expect(isEarlyCheckInOnDate(b, '2026-08-05')).toBe(true);
    expect(isEarlyCheckInOnDate(b, '2026-08-04')).toBe(false);
    expect(checkInTimeOf(b)).toBe('02:00');
  });
  it('không đánh dấu khi nhận đúng giờ chuẩn', () => {
    expect(isEarlyCheckInOnDate({ check_in_date: '2026-08-05', check_out_date: '2026-08-06' }, '2026-08-05')).toBe(false);
  });
});
