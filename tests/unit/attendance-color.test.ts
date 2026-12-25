import { describe, expect, it } from 'vitest';
import { attendanceColor } from '@/components/portal/attendance/color';

describe('attendance progress colors', () => {
  it('uses strict thresholds and distinguishes unrecorded attendance', () => {
    expect(attendanceColor(81, 100)).toBe('green');
    expect(attendanceColor(80, 100)).toBe('amber');
    expect(attendanceColor(71, 100)).toBe('amber');
    expect(attendanceColor(70, 100)).toBe('red');
    expect(attendanceColor(0, 0)).toBe('neutral');
  });
});
