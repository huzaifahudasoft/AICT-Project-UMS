import 'server-only';
import { Decimal } from 'decimal.js';
import type { ClientSession } from 'mongoose';
import { calculateWeightedScore, roundHalfUp } from '@/lib/decimal';
import { withTransaction } from '@/lib/db/transaction';
import { AppError } from '@/lib/http/errors';
import { lockIdentity } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import { editableTerm, lockTerm, offeringTerm } from '@/modules/terms/repo';
import type { MarksRequest, PlanRequest } from './dto';
import { requirePlanReader, requireTeacher } from './policy';
import { db, roster } from './repo';

type Command<T> = { actor: Principal; input: T; requestId: string };
async function offering(id: string, session: ClientSession | null = null) {
  const row = await db.offerings.findById(id).session(session).lean();
  if (!row) throw new AppError('NOT_FOUND');
  return row;
}
type Plan = NonNullable<Awaited<ReturnType<typeof db.plans.findOne>>>;
function planDto(plan: Plan) {
  return {
    id: String(plan._id),
    offeringId: String(plan.offeringId),
    status: plan.status,
    version: plan.version,
    publicationNo: plan.publicationNo,
    reopenReason: plan.reopenReason ?? null,
    items: plan.items.map((i) => ({
      key: i.key,
      group: i.group,
      name: i.name,
      maximum: i.maximum.toString(),
      weight: i.weight.toString(),
    })),
  };
}
export async function getAssessmentPlan(actor: Principal, id: string) {
  if (actor.user.role !== 'ADMIN' && actor.user.role !== 'TEACHER') throw new AppError('FORBIDDEN');
  const section = await offering(id);
  requirePlanReader(actor, section.teacherId);
  const plan = await db.plans.findOne({ offeringId: id });
  return plan ? planDto(plan) : null;
}
export async function upsertAssessmentPlan(
  { actor, input, requestId }: Command<PlanRequest>,
  id: string,
) {
  requireTeacher(actor);
  const termId = await offeringTerm(id);
  return withTransaction(async (session) => {
    await lockTerm(termId, session);
    const account = await lockIdentity(actor, session);
    if (!account) throw new AppError('UNAUTHENTICATED');
    const section = await offering(id, session);
    requireTeacher({ ...actor, user: account }, section.teacherId);
    await editableTerm(termId, session);
    if (section.status !== 'PUBLISHED')
      throw new AppError('CONFLICT', 'The offering must be published.');
    let plan = await db.plans.findOne({ offeringId: id }).session(session);
    if (
      (plan && plan.status !== 'DRAFT') ||
      (await db.marks.exists({ offeringId: id }).session(session))
    )
      throw new AppError('CONFLICT', 'The assessment plan is locked.');
    if (!plan)
      plan = new db.plans({
        offeringId: id,
        status: 'DRAFT',
        publicationNo: 0,
        items: input.items,
      });
    else {
      plan.set('items', input.items);
      plan.version += 1;
    }
    await plan.save({ session });
    const data = planDto(plan);
    await new db.audit({
      actorId: actor.user._id,
      requestId,
      entity: 'plans',
      entityId: plan._id,
      action: 'plans.save',
      sanitizedDiff: { items: data.items, version: data.version },
    }).save({ session });
    return data;
  });
}
async function grid(id: string, session: ClientSession | null = null) {
  const plan = await db.plans.findOne({ offeringId: id }).session(session);
  const students = await roster(id, session);
  const marks = await db.marks
    .find({ offeringId: id, enrollmentId: { $in: students.map((s) => s.enrollmentId) } })
    .session(session)
    .lean();
  const items = plan ? planDto(plan).items : [];
  const byCell = new Map(
    marks.map((m) => [`${String(m.enrollmentId)}:${m.itemKey}`, m.score.toString()]),
  );
  const rows = students.map((student) => {
    const scores = items.map((item) => ({
      itemKey: item.key,
      score: byCell.has(`${student.enrollmentId}:${item.key}`)
        ? roundHalfUp(byCell.get(`${student.enrollmentId}:${item.key}`) ?? '0')
        : null,
    }));
    const complete = items.length > 0 && scores.every((s) => s.score !== null);
    const total = complete
      ? roundHalfUp(
          calculateWeightedScore(
            items.map((item) => ({
              score: byCell.get(`${student.enrollmentId}:${item.key}`) ?? '0',
              max: item.maximum,
              weight: item.weight,
            })),
          ),
        )
      : null;
    return { ...student, scores, total };
  });
  return {
    plan: plan ? planDto(plan) : null,
    rows,
    completeRoster: items.length > 0 && rows.length > 0 && rows.every((r) => r.total !== null),
  };
}
export async function getOfferingMarksGrid(actor: Principal, id: string) {
  requireTeacher(actor);
  requireTeacher(actor, (await offering(id)).teacherId);
  return grid(id);
}
export async function saveOfferingMarks(
  { actor, input, requestId }: Command<MarksRequest>,
  id: string,
) {
  requireTeacher(actor);
  const termId = await offeringTerm(id);
  return withTransaction(async (session) => {
    await lockTerm(termId, session);
    const account = await lockIdentity(actor, session);
    if (!account) throw new AppError('UNAUTHENTICATED');
    const section = await offering(id, session);
    requireTeacher({ ...actor, user: account }, section.teacherId);
    await editableTerm(termId, session);
    if (section.status !== 'PUBLISHED')
      throw new AppError('CONFLICT', 'The offering must be published.');
    const plan = await db.plans.findOne({ offeringId: id }).session(session);
    if (!plan || plan.status === 'PUBLISHED')
      throw new AppError('CONFLICT', 'A writable assessment plan is required.');
    const students = await roster(id, session);
    const eligible = new Set(students.map((s) => s.enrollmentId));
    const items = new Map(plan.items.map((i) => [i.key, i]));
    for (const cell of input.scores) {
      const item = items.get(cell.itemKey);
      if (
        !item ||
        !eligible.has(cell.enrollmentId) ||
        (cell.score !== null && new Decimal(cell.score).gt(item.maximum.toString()))
      )
        throw new AppError('VALIDATION_FAILED', 'Scores must match the plan and active roster.');
    }
    for (const cell of input.scores) {
      const where = { offeringId: id, enrollmentId: cell.enrollmentId, itemKey: cell.itemKey };
      if (cell.score === null) await db.marks.deleteOne(where, { session });
      else
        await db.marks.updateOne(
          where,
          { $set: { score: cell.score, markedBy: actor.user._id }, $setOnInsert: where },
          { session, upsert: true, runValidators: true },
        );
    }
    if (plan.status === 'DRAFT' && input.scores.some((s) => s.score !== null)) {
      plan.status = 'LOCKED';
      plan.version += 1;
      await plan.save({ session });
    }
    await new db.audit({
      actorId: actor.user._id,
      requestId,
      entity: 'marks',
      entityId: plan._id,
      action: 'marks.save',
      sanitizedDiff: {
        saved: input.scores.length,
        enrollmentIds: [...new Set(input.scores.map((s) => s.enrollmentId))],
      },
    }).save({ session });
    return { saved: input.scores.length, completeRoster: (await grid(id, session)).completeRoster };
  });
}
