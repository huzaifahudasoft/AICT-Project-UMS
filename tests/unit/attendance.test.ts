import { describe, expect, it } from 'vitest';
import { saveMeetingRequest } from '@/modules/attendance/dto';
import {
  attendanceRisk,
  eligibleOnDate,
  requireCompleteSheet,
  validateMeetingDate,
} from '@/modules/attendance/policy';

const a = '000000000000000000000001';
const b = '000000000000000000000002';
const entry = (enrollmentId: string) => ({ enrollmentId, status: 'PRESENT' as const });

describe('attendance sheet rules', () => {
  it('rejects blank, incomplete, duplicate and foreign sheets', () => {
    for (const entries of [[], [entry(a)], [entry(a), entry(a)], [entry(a), entry('foreign')]])
      expect(() => {
        requireCompleteSheet([a, b], entries);
      }).toThrow();
    expect(() => {
      requireCompleteSheet([a, b], [entry(a), entry(b)]);
    }).not.toThrow();
  });
  it('requires correction reasons and rejects unknown properties', () => {
    expect(saveMeetingRequest.safeParse({ version: 2, entries: [entry(a)] }).success).toBe(false);
    expect(
      saveMeetingRequest.safeParse({ version: 2, reason: ' ', entries: [entry(a)] }).success,
    ).toBe(false);
    expect(
      saveMeetingRequest.safeParse({ version: 2, reason: 'Correction', entries: [entry(a)] })
        .success,
    ).toBe(true);
    expect(
      saveMeetingRequest.safeParse({ version: 1, entries: [entry(a)], extra: true }).success,
    ).toBe(false);
  });
  it('uses the unrounded threshold and clears recovered risk', () => {
    expect(attendanceRisk(0, 0)).toEqual({ percentage: 'Not recorded', isShortAttendance: false });
    expect(attendanceRisk(3, 4)).toEqual({ percentage: '75.00%', isShortAttendance: false });
    expect(attendanceRisk(3, 5)).toEqual({ percentage: '60.00%', isShortAttendance: true });
    expect(attendanceRisk(4, 5)).toEqual({ percentage: '80.00%', isShortAttendance: false });
  });
  it('uses campus-local enrollment date and validates scheduled class dates', () => {
    const rows = [{ _id: a, status: 'ENROLLED', enrolledAt: new Date('2026-12-06T20:00:00Z') }];
    expect(eligibleOnDate(rows, '2026-12-06')).toHaveLength(0);
    expect(eligibleOnDate(rows, '2026-12-07')).toHaveLength(1);
    const slot = { weekday: 1, effectiveFrom: '2026-12-07', effectiveTo: '2026-12-21' };
    expect(() => {
      validateMeetingDate('2026-12-07', slot, new Date('2026-12-07T00:00:00Z'));
    }).not.toThrow();
    expect(() => {
      validateMeetingDate('2026-12-14', slot, new Date('2026-12-07T00:00:00Z'));
    }).toThrow();
  });
});
