import { describe, expect, it } from 'vitest';
import { campusToUtc } from '@/lib/time';
import { scheduleConflicts } from '@/modules/enrollment/policy';
import { windowStatus } from '@/modules/terms/policy';

describe('T03 registration boundaries', () => {
  const opensAt = campusToUtc('2026-12-14', 480);
  const closesAt = campusToUtc('2026-12-15', 0);
  it.each([
    [opensAt.getTime() - 1, 'UPCOMING'],
    [opensAt.getTime(), 'OPEN'],
    [closesAt.getTime() - 1, 'OPEN'],
    [closesAt.getTime(), 'CLOSED'],
    [closesAt.getTime() + 1, 'CLOSED'],
  ] as const)('at %d the active window is %s', (instant, expected) => {
    const window = { opensAt, closesAt };
    expect(windowStatus('ACTIVE', window, new Date(instant))).toBe(expected);
    expect(windowStatus('CLOSED', window, new Date(instant))).toBe('CLOSED');
  });
});

const weekly = {
  kind: 'CLASS' as const,
  weekday: 1,
  effectiveFrom: '2026-12-07',
  effectiveTo: '2026-12-21',
  startMin: 540,
  endMin: 600,
};
const exam = (date: string, startMin = 595) => ({
  kind: 'FINAL' as const,
  startMin,
  endMin: 670,
  date,
  effectiveFrom: date,
  effectiveTo: date,
});

it('compares only shared class occurrences, including the last effective day', () => {
  expect(scheduleConflicts([weekly], [{ ...weekly, weekday: 2 }])).toBe(false);
  expect(scheduleConflicts([weekly], [{ ...weekly, startMin: 600, endMin: 660 }])).toBe(false);
  expect(scheduleConflicts([weekly], [exam('2026-12-28')])).toBe(false);
  expect(scheduleConflicts([weekly], [exam('2026-12-21')])).toBe(true);
  expect(scheduleConflicts([exam('2026-12-07', 600)], [weekly])).toBe(false);
  expect(scheduleConflicts([exam('2026-12-07')], [weekly])).toBe(true);
});

it('compares exams to other exams on the same local date only', () => {
  const midterm = { ...exam('2026-12-08'), kind: 'MIDTERM' as const };
  expect(scheduleConflicts([midterm], [exam('2026-12-07')])).toBe(false);
  expect(scheduleConflicts([midterm], [exam('2026-12-08')])).toBe(true);
});
