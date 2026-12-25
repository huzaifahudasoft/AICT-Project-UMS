// Verify ownership and the enrollment interval at each saved meeting start.
export type OwnAttendanceScope = Readonly<{
  studentId: string;
  enrollmentId: string;
}>;

import { calculateAttendancePercentage } from '@/lib/decimal';
import { AppError } from '@/lib/http/errors';
import { isoWeekday, utcToCampus } from '@/lib/time/server';
import type { Principal } from '@/modules/auth/service';
import type { SaveMeetingRequest } from './dto';

export function requireAssignedTeacher(actor: Principal, teacherId: { toString(): string }) {
  if (actor.user.role !== 'TEACHER' || String(actor.user._id) !== String(teacherId))
    throw new AppError('FORBIDDEN');
}

export function validateMeetingDate(
  date: string,
  slot: { weekday?: number | null; effectiveFrom: string; effectiveTo: string },
  now: Date,
) {
  if (
    date > utcToCampus(now).date ||
    date < slot.effectiveFrom ||
    date > slot.effectiveTo ||
    isoWeekday(date) !== slot.weekday
  )
    throw new AppError(
      'VALIDATION_FAILED',
      'Choose a scheduled class date that is not in the future.',
    );
}

export function eligibleOnDate(
  enrollments: readonly { _id: { toString(): string }; status: string; enrolledAt: Date }[],
  date: string,
) {
  return enrollments.filter(
    (e) => e.status === 'ENROLLED' && utcToCampus(e.enrolledAt).date <= date,
  );
}

export function requireCompleteSheet(
  eligibleIds: readonly string[],
  entries: SaveMeetingRequest['entries'],
) {
  const expected = new Set(eligibleIds);
  const received = new Set(entries.map((entry) => entry.enrollmentId));
  if (
    expected.size === 0 ||
    expected.size !== eligibleIds.length ||
    received.size !== entries.length ||
    received.size !== expected.size ||
    [...received].some((id) => !expected.has(id))
  )
    throw new AppError('VALIDATION_FAILED', 'Submit exactly one entry for every eligible student.');
}

export function attendanceRisk(present: number, total: number, threshold: string | number = 75) {
  const result = calculateAttendancePercentage(present, total, threshold);
  return { percentage: result.display, isShortAttendance: result.belowThreshold };
}
