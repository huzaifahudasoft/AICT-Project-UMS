import 'server-only';
import { Types, type ClientSession } from 'mongoose';
import { staffGrants, type StaffGrant } from '@/lib/auth';
import type { DocumentId } from '@/lib/db';
import { models as db } from '@/lib/db/modelRegistry';
import type { Account } from '@/modules/auth/repo';
import { literal, options, page } from '@/modules/catalog/repo';
import type { EffectiveGrantsDto, GrantSearch, RegistrySearch, RegistryStudent } from './dto';

export async function liveGrants(user: Account): Promise<EffectiveGrantsDto | null> {
  if (user.role !== 'STAFF' || !user.departmentId) return null;
  const row = await db.staffGrants
    .findOne({ staffId: user._id, departmentId: user.departmentId }, 'grants version')
    .lean();
  return {
    departmentId: String(user.departmentId),
    grants: staffGrants.filter((g) => row?.grants.includes(g)),
    version: row?.version ?? 0,
  };
}
export function records(input: GrantSearch) {
  const { departmentId, staffId } = input;
  const filter = { ...(departmentId && { departmentId }), ...(staffId && { staffId }) };
  return page(
    db.staffGrants
      .find(filter, 'staffId departmentId grants grantedBy reason version', options(input))
      .lean(),
    db.staffGrants.countDocuments(filter),
  );
}
export const target = (id: string, session: ClientSession) =>
  db.users.findById(id, 'role departmentId').session(session).lean();
export const current = (staffId: DocumentId, session: ClientSession) =>
  db.staffGrants.findOne({ staffId }).session(session);
export const newRecord = (staffId: DocumentId) => new db.staffGrants({ staffId });
export const invalidateSessions = (staffId: DocumentId, session: ClientSession) =>
  db.users.updateOne({ _id: staffId }, { $inc: { authVersion: 1, version: 1 } }, { session });

export async function requeue(staffId: DocumentId, actorId: DocumentId, session: ClientSession) {
  const cases = await db.cases
    .find({ assigneeId: staffId, status: { $in: ['REVIEW', 'FORWARDED', 'NEEDS_INFO'] } }, 'status')
    .session(session)
    .lean();
  if (!cases.length) return 0;
  const events = cases.map(({ _id, status }) => ({
    caseId: _id,
    actorId,
    stage: status === 'FORWARDED' ? ('FORWARDED' as const) : ('PENDING' as const),
    visibility: 'INTERNAL' as const,
    text: 'Staff scope revoked. Assignment returned to the Admin queue.',
  }));
  await db.cases.bulkWrite(
    events.map(({ caseId, stage }) => ({
      updateOne: {
        filter: { _id: caseId, assigneeId: staffId },
        update: { $unset: { assigneeId: 1 }, $set: { status: stage }, $inc: { version: 1 } },
      },
    })),
    { session },
  );
  await db.caseEvents.insertMany(events, { session });
  return cases.length;
}

export function audit(
  session: ClientSession,
  requestId: string,
  row: ReturnType<typeof newRecord>,
  before: StaffGrant[],
  requeuedCount: number,
) {
  return new db.audit({
    actorId: row.grantedBy,
    requestId,
    entity: 'staffGrants',
    entityId: row._id,
    action: 'staff.grants.update',
    reason: row.reason,
    sanitizedDiff: {
      staffId: String(row.staffId),
      departmentId: String(row.departmentId),
      before,
      after: [...row.grants],
      requeuedCount,
      version: row.version,
    },
  }).save({ session });
}

export async function students(input: RegistrySearch, departmentId: string | undefined) {
  const { programId, semesterNo, status, q } = input;
  const match = q && literal(q);
  const department = departmentId ? { departmentId: new Types.ObjectId(departmentId) } : {};
  const filter = {
    role: 'STUDENT' as const,
    ...department,
    ...(programId && { programId: new Types.ObjectId(programId) }),
    ...(semesterNo && { semesterNo }),
    ...(status && { status }),
    ...(match && { $or: [{ fullName: match }, { rollOrEmpId: match }] }),
  };
  const { sort, skip, limit } = options(input);
  const active = await db.terms.findOne({ status: 'ACTIVE' }, '_id').lean();
  const termId = active?._id ?? null;
  const rows = db.users.aggregate<RegistryStudent>([
    { $match: filter },
    {
      $project: {
        fullName: 1,
        rollOrEmpId: 1,
        departmentId: 1,
        programId: 1,
        semesterNo: 1,
        status: 1,
      },
    },
    { $sort: sort },
    { $skip: skip },
    { $limit: limit },
    {
      $lookup: {
        from: 'programs',
        localField: 'programId',
        foreignField: '_id',
        pipeline: [{ $match: department }, { $project: { code: 1 } }],
        as: 'program',
      },
    },
    {
      $lookup: {
        from: 'enrollments',
        localField: '_id',
        foreignField: 'studentId',
        pipeline: [
          { $match: { termId } },
          {
            $lookup: {
              from: 'offerings',
              localField: 'offeringId',
              foreignField: '_id',
              pipeline: [
                { $match: { termId, ...department } },
                { $project: { courseId: 1, section: 1, credits: 1 } },
              ],
              as: 'offering',
            },
          },
          { $unwind: '$offering' },
          {
            $lookup: {
              from: 'courses',
              localField: 'offering.courseId',
              foreignField: '_id',
              pipeline: [{ $match: department }, { $project: { code: 1, title: 1 } }],
              as: 'course',
            },
          },
          { $unwind: '$course' },
          {
            $project: {
              _id: 0,
              courseCode: '$course.code',
              courseTitle: '$course.title',
              section: '$offering.section',
              credits: '$offering.credits',
              status: 1,
            },
          },
          { $sort: { courseCode: 1, section: 1 } },
        ],
        as: 'registrations',
      },
    },
    {
      $project: {
        _id: 0,
        id: { $toString: '$_id' },
        fullName: 1,
        rollOrEmpId: 1,
        departmentId: { $toString: '$departmentId' },
        programId: { $toString: '$programId' },
        programCode: { $first: '$program.code' },
        semesterNo: 1,
        status: 1,
        registrations: 1,
      },
    },
  ]);
  return page(rows, db.users.countDocuments(filter));
}
