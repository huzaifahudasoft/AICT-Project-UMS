import 'server-only';
import type { ClientSession } from 'mongoose';
import { models as db } from '@/lib/db/modelRegistry';
import { eligibleOnDate } from './policy';

export { db };
export async function roster(
  offeringId: string,
  date: string,
  session: ClientSession | null = null,
) {
  const rows = await db.enrollments
    .find({ offeringId, status: 'ENROLLED' })
    .session(session)
    .lean();
  const eligibleIds = new Set(eligibleOnDate(rows, date).map((e) => String(e._id)));
  const eligible = rows.filter((e) => eligibleIds.has(String(e._id)));
  const users = await db.users
    .find({ _id: { $in: eligible.map((e) => e.studentId) } }, 'fullName rollOrEmpId')
    .session(session)
    .lean();
  const names = new Map(users.map((u) => [String(u._id), u]));
  return eligible.map((e) => ({
    enrollmentId: String(e._id),
    studentId: String(e.studentId),
    fullName: names.get(String(e.studentId))?.fullName ?? '',
    rollOrEmpId: names.get(String(e.studentId))?.rollOrEmpId ?? '',
  }));
}
export async function attendanceRows(
  enrollmentIds: string[],
  session: ClientSession | null = null,
) {
  return db.attendance
    .find({ enrollmentId: { $in: enrollmentIds } })
    .session(session)
    .lean();
}
