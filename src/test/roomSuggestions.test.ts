import { describe, expect, it } from 'vitest';
import { computeFlexibleSuggestions, computeRoomSuggestions } from '@/lib/roomSuggestions';

const room = { id: 'room-1', room_number: '101' };
const existing = [{
  id: 'booking-1',
  room_id: room.id,
  check_in_date: '2026-08-07',
  check_out_date: '2026-08-08',
  check_in_time: '04:00:00',
  check_out_time: '21:00:00',
  guest_name: 'Khách A',
  status: 'pending',
}];

describe('room suggestions with boundary times', () => {
  it('blocks the previous stay when the next guest checks in at 04:00', () => {
    const result = computeRoomSuggestions([room], existing, '2026-08-06', '2026-08-07', {
      checkInTime: '14:00',
      checkOutTime: '12:00',
    });

    expect(result.singles).toHaveLength(0);
    expect(computeFlexibleSuggestions(
      [room], existing, '2026-08-06', '2026-08-07', '14:00', '12:00'
    )[0]?.reasons[0]).toContain('nhận 04:00');
  });

  it('blocks the next stay when the current guest checks out at 21:00', () => {
    const result = computeRoomSuggestions([room], existing, '2026-08-08', '2026-08-09', {
      checkInTime: '14:00',
      checkOutTime: '12:00',
    });

    expect(result.singles).toHaveLength(0);
    expect(computeFlexibleSuggestions(
      [room], existing, '2026-08-08', '2026-08-09', '14:00', '12:00'
    )[0]?.reasons[0]).toContain('trả 21:00');
  });

  it.each([1, 2, 3])('keeps both boundary searches blocked on verification run %s', () => {
    const before = computeRoomSuggestions([room], existing, '2026-08-06', '2026-08-07', {
      checkInTime: '14:00',
      checkOutTime: '12:00',
    });
    const after = computeRoomSuggestions([room], existing, '2026-08-08', '2026-08-09', {
      checkInTime: '14:00',
      checkOutTime: '12:00',
    });

    expect(before.singles).toHaveLength(0);
    expect(after.singles).toHaveLength(0);
  });
});
describe('back-to-back stays with flexible hours', () => {
  const earlyIn = [{
    id: 'booking-2',
    room_id: room.id,
    check_in_date: '2026-08-05',
    check_out_date: '2026-08-06',
    check_in_time: '05:00:00',
    check_out_time: '12:00:00',
    guest_name: 'Khách B',
    status: 'pending',
  }];

  it('allows 04/08 14:00 → 05/08 04:00 when the next guest arrives 05/08 05:00', () => {
    const result = computeRoomSuggestions([room], earlyIn, '2026-08-04', '2026-08-05', {
      checkInTime: '14:00',
      checkOutTime: '04:00',
    });
    expect(result.singles.map(r => r.id)).toContain(room.id);
  });

  it('still blocks when the requested checkout 06:00 overlaps the 05:00 arrival', () => {
    const result = computeRoomSuggestions([room], earlyIn, '2026-08-04', '2026-08-05', {
      checkInTime: '14:00',
      checkOutTime: '06:00',
    });
    expect(result.singles).toHaveLength(0);
  });
});
