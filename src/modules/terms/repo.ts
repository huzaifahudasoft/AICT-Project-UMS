import 'server-only';
import { type ClientSession } from 'mongoose';
import type { DocumentId } from '@/lib/db';
import { models as db } from '@/lib/db/modelRegistry';
import { AppError } from '@/lib/http/errors';
import { literal, options, page } from '@/modules/catalog/repo';
import type {
  Advancement,
  OfferingCreate,
  OfferingSearch,
  TermCreate,
  TermSearch,
  WindowSearch,
} from './dto';
import { requireUnlocked, type offeringScope, type visibleTerms, type windowScope } from './policy';

export function lockTerm(id: string, session: ClientSession) {
  return db.locks.updateOne(
    { key: `term:${id}` },
    { $inc: { serial: 1 } },
    { upsert: true, session },
  );
}
export function auditor(session: ClientSession, actorId: DocumentId, requestId: string) {
  return (
    entity: 'terms' | 'offerings' | 'windows',
    row: { _id: DocumentId; version: number },
    action: string,
    diff: Record<string, unknown> = {},
  ) =>
    new db.audit({
      actorId,
      requestId,
      entity,
      entityId: row._id,
      action: `${entity}.${action}`,
      sanitizedDiff: { ...diff, version: row.version },
    }).save({ session });
}

export function terms(query: TermSearch, scope: ReturnType<typeof visibleTerms>) {
  const where = {
    $and: [scope, query.status ? { status: query.status } : {}],
    ...(query.q && { code: literal(query.q) }),
  };
  return page(db.terms.find(where, null, options(query)).lean(), db.terms.countDocuments(where));
}
export async function offerings(
  query: OfferingSearch,
  scope: NonNullable<ReturnType<typeof offeringScope>>,
) {
  const match = query.q && literal(query.q);
  const where = {
    ...scope,
    ...(match && {
      $or: [
        { section: match },
        {
          courseId: {
            $in: await db.courses.distinct('_id', { $or: [{ code: match }, { title: match }] }),
          },
        },
      ],
    }),
  };
  return page(
    db.offerings.find(where, null, options(query)).lean(),
    db.offerings.countDocuments(where),
  );
}
export async function windows(query: WindowSearch, scope: ReturnType<typeof windowScope>) {
  const result = await page(
    db.windows.find(scope, null, options(query)).lean(),
    db.windows.countDocuments(scope),
  );
  const terms = await db.terms
    .find({ _id: { $in: result.rows.map((w) => w.termId) } }, 'status timezone')
    .lean();
  return { ...result, terms: new Map(terms.map((t) => [String(t._id), t])) };
}

export const policy = (id: string, session: ClientSession) =>
  db.policies.findById(id, 'revision').session(session).lean();
export const activeTerm = (session: ClientSession) =>
  db.terms.findOne({ status: 'ACTIVE' }, 'code').session(session).lean();
export const addTerm = (id: string, input: TermCreate, timezone: string, session: ClientSession) =>
  new db.terms({ ...input, _id: id, timezone, status: 'DRAFT' }).save({ session });
export async function editableTerm(id: string, session: ClientSession) {
  const row = await db.terms.findById(id).session(session);
  if (!row) throw new AppError('NOT_FOUND');
  requireUnlocked(row.status);
  return row;
}

export async function closureBlockers(termId: DocumentId, session: ClientSession) {
  const sections = await db.offerings
    .find(
      { termId, status: 'PUBLISHED', occupied: { $gt: 0 } },
      'occupied courseId section programId',
    )
    .session(session)
    .lean();
  const totals = await db.enrollments
    .aggregate<{ _id: DocumentId; active: number; published: number }>([
      { $match: { termId, status: 'ENROLLED', offeringId: { $in: sections.map((s) => s._id) } } },
      {
        $lookup: {
          from: 'results',
          localField: '_id',
          foreignField: 'enrollmentId',
          let: { student: '$studentId', section: '$offeringId' },
          pipeline: [
            {
              $match: {
                termId,
                current: true,
                publishedAt: { $lte: new Date() },
                $expr: {
                  $and: [
                    { $eq: ['$studentId', '$$student'] },
                    { $eq: ['$offeringId', '$$section'] },
                  ],
                },
              },
            },
            { $project: { _id: 1 } },
          ],
          as: 'release',
        },
      },
      {
        $group: {
          _id: '$offeringId',
          active: { $sum: 1 },
          published: { $sum: { $size: '$release' } },
        },
      },
    ])
    .session(session);
  const counts = new Map(totals.map((r) => [String(r._id), r]));
  const gaps = sections.flatMap((row) => {
    const total = counts.get(String(row._id));
    const count = Math.max(row.occupied, total?.active ?? 0) - (total?.published ?? 0);
    return count > 0 ? [{ ...row, count }] : [];
  });
  const courses = await db.courses
    .find({ _id: { $in: gaps.map((g) => g.courseId) } }, 'code')
    .session(session)
    .lean();
  const programs = await db.programs
    .find({ _id: { $in: gaps.map((g) => g.programId) } }, 'code')
    .session(session)
    .lean();
  const missing = gaps.map((g) => ({
    section: `${programs.find((p) => p._id.equals(g.programId))?.code ?? 'Program'} / ${courses.find((c) => c._id.equals(g.courseId))?.code ?? 'Course'} · ${g.section}`,
    count: g.count,
  }));
  const cases = await db.cases
    .aggregate<{ caseNo: string }>([
      {
        $match: {
          type: 'WITHDRAWAL',
          status: { $in: ['PENDING', 'REVIEW', 'FORWARDED', 'NEEDS_INFO'] },
        },
      },
      {
        $lookup: {
          from: 'enrollments',
          localField: 'enrollmentId',
          foreignField: '_id',
          as: 'registration',
        },
      },
      { $match: { 'registration.termId': termId } },
      { $project: { caseNo: 1 } },
    ])
    .session(session);
  return { missing, pending: cases.map((c) => c.caseNo) };
}

export function windowFor(termId: DocumentId, programId: string, session: ClientSession) {
  return db.windows.findOne({ termId, programId }).session(session);
}
export const newWindow = (termId: DocumentId, programId: string) =>
  new db.windows({ termId, programId });
export function advance(
  { programId, fromSemesterNo }: Advancement,
  limit: number,
  session: ClientSession,
) {
  return db.users.updateMany(
    {
      role: 'STUDENT',
      status: 'ACTIVE',
      programId,
      semesterNo: { $eq: fromSemesterNo, $lt: limit },
    },
    { $inc: { semesterNo: 1, version: 1 } },
    { session },
  );
}

export const activeCourse = (id: string, session: ClientSession) =>
  db.courses
    .findOne({ _id: id, status: 'ACTIVE' }, 'departmentId creditHours')
    .session(session)
    .lean();
export const activeTeacher = (id: string, session: ClientSession) =>
  db.users.exists({ _id: id, role: 'TEACHER', status: 'ACTIVE' }).session(session);
export function addOffering(
  input: OfferingCreate,
  departmentId: DocumentId,
  credits: number,
  session: ClientSession,
) {
  return new db.offerings({ ...input, departmentId, credits, status: 'DRAFT', occupied: 0 }).save({
    session,
  });
}
export async function offeringTerm(id: string) {
  const row = await db.offerings.findById(id, 'termId').lean();
  if (!row) throw new AppError('NOT_FOUND');
  return String(row.termId);
}
export async function getOffering(id: string, termId: string, session: ClientSession) {
  const row = await db.offerings.findOne({ _id: id, termId }).session(session);
  if (!row) throw new AppError('NOT_FOUND');
  return row;
}
export async function checkSchedule(
  row: { _id: DocumentId; termId: DocumentId },
  capacity: number,
  publishing: boolean,
  session: ClientSession,
) {
  const slots = await db.slots
    .find(
      {
        offeringId: row._id,
        termId: row.termId,
        status: { $in: publishing ? ['DRAFT', 'PUBLISHED'] : ['PUBLISHED'] },
      },
      'roomId kind',
    )
    .session(session)
    .lean();
  if (publishing && !slots.some((s) => s.kind === 'CLASS'))
    throw new AppError(
      'CONFLICT',
      'Schedule at least one class slot before publishing this offering.',
    );
  const ids = [...new Set(slots.map((s) => String(s.roomId)))];
  if (!ids.length) return;
  const enough = await db.rooms
    .countDocuments({ _id: { $in: ids }, status: 'ACTIVE', capacity: { $gte: capacity } })
    .session(session);
  if (enough !== ids.length)
    throw new AppError(
      'CONFLICT',
      'Every scheduled room must be active and have enough seats for this capacity.',
    );
}

export async function readiness(termId: DocumentId, session: ClientSession | null = null) {
  const sections = await db.offerings.find({ termId }, '_id status').session(session).lean();
  const ids = sections.map((row) => row._id);
  const enrollments = await db.enrollments
    .find({ termId, status: 'ENROLLED' }, '_id offeringId')
    .session(session)
    .lean();
  const plans = await db.plans
    .find({ offeringId: { $in: ids } }, 'offeringId status items.key')
    .session(session)
    .lean();
  const marks = await db.marks
    .find(
      { offeringId: { $in: ids }, enrollmentId: { $in: enrollments.map((row) => row._id) } },
      'enrollmentId itemKey',
    )
    .session(session)
    .lean();
  const markKeys = new Set(marks.map((row) => `${String(row.enrollmentId)}:${row.itemKey}`));
  const activeSections = sections.filter((section) =>
    enrollments.some((row) => row.offeringId.equals(section._id)),
  );
  const unpublishedPlans =
    plans.filter((plan) => plan.status !== 'PUBLISHED').length +
    activeSections.filter(
      (section) =>
        section.status === 'PUBLISHED' &&
        !plans.some((plan) => plan.offeringId.equals(section._id)),
    ).length;
  const incompletePlans = activeSections.filter((section) => {
    const plan = plans.find((row) => row.offeringId.equals(section._id));
    if (!plan || !plan.items.length) return true;
    return enrollments
      .filter((row) => row.offeringId.equals(section._id))
      .some((row) => plan.items.some((item) => !markKeys.has(`${String(row._id)}:${item.key}`)));
  }).length;
  const draftSlots = await db.slots.countDocuments({ termId, status: 'DRAFT' }).session(session);
  const draftInvoices = await db.invoices
    .countDocuments({ termId, state: 'DRAFT' })
    .session(session);
  const enrollmentIds = await db.enrollments.distinct('_id', { termId }).session(session);
  const openWithdrawalCases = await db.cases
    .countDocuments({
      type: 'WITHDRAWAL',
      status: { $in: ['PENDING', 'REVIEW', 'FORWARDED', 'NEEDS_INFO'] },
      enrollmentId: { $in: enrollmentIds },
    })
    .session(session);
  return {
    draftSlots,
    draftInvoices,
    unpublishedPlans,
    incompletePlans,
    openWithdrawalCases,
    activeEnrollments: enrollments.length,
  };
}
