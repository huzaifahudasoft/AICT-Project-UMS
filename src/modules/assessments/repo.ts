import 'server-only';
import type { ClientSession } from 'mongoose';
import { models as db } from '@/lib/db/modelRegistry';
export { db };
export async function roster(offeringId: string, session: ClientSession | null = null) {
  const enrollments = await db.enrollments
    .find({ offeringId, status: 'ENROLLED' })
    .session(session)
    .lean();
  const users = await db.users
    .find({ _id: { $in: enrollments.map((e) => e.studentId) } }, 'fullName rollOrEmpId')
    .session(session)
    .lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  return enrollments
    .map((e) => ({
      enrollmentId: String(e._id),
      fullName: byId.get(String(e.studentId))?.fullName ?? '',
      rollOrEmpId: byId.get(String(e.studentId))?.rollOrEmpId ?? '',
    }))
    .sort((a, b) => a.rollOrEmpId.localeCompare(b.rollOrEmpId));
}
