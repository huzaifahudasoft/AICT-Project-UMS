import 'server-only';
import type { ClientSession, InferSchemaType } from 'mongoose';
import type { DocumentId } from '@/lib/db';
import { models as db } from '@/lib/db/modelRegistry';
import { AppError } from '@/lib/http/errors';
import { labels } from '@/modules/calendar/repo';
import { literal, options, page } from '@/modules/catalog/repo';
import type { offeringSchema } from '@/modules/terms/schema';
import type {
  ConfirmedEnrollment,
  EnrollmentSearch,
  RosterSearch,
  WithdrawalCase,
  WithdrawalRequest,
} from './dto';
import type { EnrollmentScope, Student } from './policy';

export type Section = InferSchemaType<typeof offeringSchema> & { _id: DocumentId };
type Term = { _id: DocumentId; policyId: DocumentId };

export const activeTerm = () => db.terms.findOne({ status: 'ACTIVE' }).lean();

function publishedSlots(sections: Section[], session: ClientSession | null) {
  return db.slots
    .find({
      offeringId: { $in: sections.map((s) => s._id) },
      termId: { $in: sections.map((s) => s.termId) },
      status: 'PUBLISHED',
    })
    .sort({ effectiveFrom: 1, startMin: 1, _id: 1 })
    .session(session)
    .lean();
}

export async function registration(
  { _id: studentId, programId }: Student,
  { _id: termId, policyId }: Term,
  session: ClientSession | null = null,
  offeringId?: string,
) {
  const policy = await db.policies.findById(policyId, 'creditCap').session(session).lean();
  const window = await db.windows.findOne({ termId, programId }).session(session).lean();
  const attempts = await db.enrollments
    .find({ studentId, termId }, 'offeringId courseId status')
    .session(session)
    .lean();
  const enrolled = attempts.filter((a) => a.status === 'ENROLLED').map((a) => a.offeringId);
  const sections = await db.offerings
    .find({
      termId,
      $or: [
        { status: 'PUBLISHED', ...(offeringId && { _id: offeringId }) },
        { _id: { $in: enrolled } },
      ],
    })
    .session(session)
    .lean();
  const slots = await publishedSlots(sections, session);
  return { creditCap: policy?.creditCap ?? 18, window, attempts, sections, slots };
}

export async function sectionLabels(
  sections: Section[],
  slots: Awaited<ReturnType<typeof publishedSlots>>,
) {
  const [{ courses, rooms }, teachers] = await Promise.all([
    labels(
      sections.map((s) => s.courseId),
      slots.map((s) => String(s.roomId)),
    ),
    db.users
      .find({ _id: { $in: sections.map((s) => s.teacherId) }, role: 'TEACHER' }, 'fullName')
      .lean(),
  ]);
  return {
    courses,
    rooms,
    teachers: new Map(teachers.map((t) => [String(t._id), t.fullName])),
    schedule: Map.groupBy(slots, (slot) => String(slot.offeringId)),
  };
}

export async function reserve(
  section: Section,
  studentId: DocumentId,
  enrolledAt: Date,
  session: ClientSession,
) {
  const { _id: offeringId, courseId, termId } = section;
  const seat = await db.offerings.findOneAndUpdate(
    { _id: offeringId, status: 'PUBLISHED', $expr: { $lt: ['$occupied', '$capacity'] } },
    { $inc: { occupied: 1, version: 1 } },
    { session },
  );
  if (!seat) throw new AppError('CAPACITY_REACHED');
  const row = await new db.enrollments({
    studentId,
    offeringId,
    termId,
    courseId,
    enrolledAt,
    status: 'ENROLLED',
  }).save({ session });
  const course = await db.courses.findById(courseId, 'code').session(session).lean().orFail();
  return {
    id: String(row._id),
    offeringId: String(offeringId),
    courseCode: course.code,
    credits: section.credits,
    status: 'ENROLLED' as const,
  };
}

export function audit(
  session: ClientSession,
  actorId: DocumentId,
  requestId: string,
  entity: 'enrollments' | 'cases',
  data: ConfirmedEnrollment | WithdrawalCase,
) {
  return new db.audit({
    actorId,
    requestId,
    entity,
    entityId: data.id,
    action: entity === 'enrollments' ? 'enrollments.create' : 'cases.withdrawal',
    sanitizedDiff: data,
  }).save({ session });
}

export function enqueue(
  session: ClientSession,
  resourceId: string,
  studentId: DocumentId,
  teacherId: DocumentId,
) {
  const kind = 'ENROLLMENT_CONFIRMED';
  const eventKey = `${kind}:${resourceId}`;
  return db.outbox.updateOne(
    { eventKey },
    {
      $setOnInsert: {
        eventKey,
        kind,
        resourceId,
        recipientIds: [studentId, teacherId],
        state: 'PENDING',
        attempts: 0,
        nextRunAt: new Date(),
      },
    },
    { session, upsert: true, runValidators: true },
  );
}

export async function list(query: EnrollmentSearch, scope: EnrollmentScope) {
  const { termId, offeringId } = query;
  const studentId = scope.studentId ?? query.studentId;
  const section =
    scope.teacherId || scope.departmentId
      ? {
          $in: await db.offerings.distinct('_id', {
            ...scope,
            ...(termId && { termId }),
            ...(offeringId && { _id: offeringId }),
          }),
        }
      : offeringId;
  const where = {
    ...(termId && { termId }),
    ...(studentId && { studentId }),
    ...(section && { offeringId: section }),
  };
  return page(
    db.enrollments.find(where, null, options(query)).lean(),
    db.enrollments.countDocuments(where),
  );
}

const pending = {
  type: 'WITHDRAWAL',
  status: { $in: ['PENDING', 'REVIEW', 'FORWARDED', 'NEEDS_INFO'] },
} as const;
export async function history(
  studentId: DocumentId,
  rows: Awaited<ReturnType<typeof list>>['rows'],
) {
  const enrollmentId = { $in: rows.map((r) => r._id) };
  const [sections, terms, results, cases] = await Promise.all([
    db.offerings.find({ _id: { $in: rows.map((r) => r.offeringId) } }).lean(),
    db.terms.find({ _id: { $in: rows.map((r) => r.termId) } }, 'code status').lean(),
    db.results.distinct('enrollmentId', { enrollmentId }),
    db.cases.find({ ...pending, studentId, enrollmentId }, 'caseNo enrollmentId').lean(),
  ]);
  const slots = await publishedSlots(sections, null);
  return {
    sections: new Map(sections.map((s) => [String(s._id), s])),
    terms: new Map(terms.map((t) => [String(t._id), t])),
    results: new Set(results.map(String)),
    cases: new Map(cases.map((c) => [String(c.enrollmentId), c.caseNo])),
    labels: await sectionLabels(sections, slots),
  };
}

type RosterRow = {
  enrollmentId: DocumentId;
  studentId: DocumentId;
  fullName: string;
  rollOrEmpId: string;
  enrolledAt: Date;
  status: 'ENROLLED' | 'WITHDRAWN';
};
export async function roster(id: string, scope: EnrollmentScope, query: RosterSearch) {
  const offering = await db.offerings.findOne({ _id: id, ...scope }, 'termId').lean();
  if (!offering)
    throw new AppError(scope.teacherId || scope.departmentId ? 'FORBIDDEN' : 'NOT_FOUND');
  const { skip, limit, sort } = options(query);
  const match = query.q && literal(query.q);
  const [result] = await db.enrollments.aggregate<{
    rows: RosterRow[];
    count: { total: number }[];
  }>([
    { $match: { offeringId: offering._id, termId: offering.termId } },
    {
      $lookup: {
        from: 'users',
        localField: 'studentId',
        foreignField: '_id',
        pipeline: [{ $match: { role: 'STUDENT' } }, { $project: { fullName: 1, rollOrEmpId: 1 } }],
        as: 'student',
      },
    },
    { $unwind: '$student' },
    {
      $project: {
        enrollmentId: '$_id',
        studentId: 1,
        fullName: '$student.fullName',
        rollOrEmpId: '$student.rollOrEmpId',
        enrolledAt: 1,
        status: 1,
      },
    },
    ...(match ? [{ $match: { $or: [{ fullName: match }, { rollOrEmpId: match }] } }] : []),
    {
      $facet: {
        rows: [{ $sort: sort }, { $skip: skip }, { $limit: limit }, { $unset: '_id' }],
        count: [{ $count: 'total' }],
      },
    },
  ]);
  return { rows: result?.rows ?? [], total: result?.count[0]?.total ?? 0 };
}

export async function enrollmentTerm(id: string, studentId: DocumentId) {
  const row = await db.enrollments.findOne({ _id: id, studentId }, 'termId').lean();
  if (!row) throw new AppError('NOT_FOUND');
  return String(row.termId);
}

export async function withdrawalTarget(
  id: string,
  termId: string,
  studentId: DocumentId,
  session: ClientSession,
) {
  const row = await db.enrollments.findOne({ _id: id, termId, studentId }).session(session).lean();
  if (!row) throw new AppError('NOT_FOUND');
  if (row.status !== 'ENROLLED') throw new AppError('CONFLICT', 'This enrollment is not active.');
  const enrollmentId = row._id;
  if (await db.cases.exists({ ...pending, enrollmentId }).session(session))
    throw new AppError('DUPLICATE', 'A withdrawal request is already open.');
  if (await db.results.exists({ enrollmentId }).session(session))
    throw new AppError('CONFLICT', 'Withdrawal is unavailable after result publication.');
  const section = await db.offerings
    .findOne({ _id: row.offeringId, termId }, 'departmentId')
    .session(session)
    .lean()
    .orFail();
  return { studentId, enrollmentId, departmentId: section.departmentId };
}

export async function openCase(
  target: Awaited<ReturnType<typeof withdrawalTarget>>,
  input: WithdrawalRequest,
  session: ClientSession,
) {
  const counter = await db.counters
    .findOneAndUpdate(
      { namespace: 'case' },
      { $inc: { value: 1, version: 1 } },
      { session, returnDocument: 'after' },
    )
    .orFail();
  const caseNo = `CASE-${String(counter.value).padStart(6, '0')}`;
  const row = await new db.cases({
    ...target,
    ...input,
    caseNo,
    type: 'WITHDRAWAL',
    status: 'PENDING',
  }).save({ session });
  await new db.caseEvents({
    caseId: row._id,
    actorId: target.studentId,
    stage: 'PENDING',
    visibility: 'PUBLIC',
    text: 'Withdrawal request received.',
  }).save({ session });
  return row;
}
