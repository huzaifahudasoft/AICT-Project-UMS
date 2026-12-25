import 'server-only';
import { Decimal } from 'decimal.js';
import { Types, type ClientSession, type InferSchemaType } from 'mongoose';
import { z } from 'zod';
import { roundHalfUp } from '@/lib/decimal';
import { withTransaction } from '@/lib/db/transaction';
import { AppError } from '@/lib/http/errors';
import { lockIdentity } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import { checkVersion } from '@/modules/catalog/policy';
import { editableTerm, lockTerm } from '@/modules/terms/repo';
import { formCreate, formSearch, formUpdate, responseInput } from './dto';
import { requireAdmin, requireReader, requireStudent, requireSummary, windowState } from './policy';
import { db, form, offering } from './repo';
import type { qaFormSchema } from './schema';
type Cmd<T> = { actor: Principal; input: T; requestId: string; version?: number | undefined };
type Form = InferSchemaType<typeof qaFormSchema> & { _id: import('@/lib/db').DocumentId };
async function audit(
  session: ClientSession,
  actor: Principal,
  requestId: string,
  row: Form,
  action: string,
) {
  await new db.audit({
    actorId: actor.user._id,
    requestId,
    entity: 'qaForms',
    entityId: row._id,
    action,
    sanitizedDiff: { offeringId: String(row.offeringId), version: row.version },
  }).save({ session });
}
async function visible(actor: Principal, row: Form, session: ClientSession | null = null) {
  requireReader(actor);
  const section = await offering(String(row.offeringId), session);
  if (actor.user.role === 'TEACHER' && !section.teacherId.equals(actor.user._id))
    throw new AppError('FORBIDDEN');
  if (
    actor.user.role === 'STUDENT' &&
    !(await db.enrollments
      .exists({ offeringId: row.offeringId, studentId: actor.user._id, status: 'ENROLLED' })
      .session(session))
  )
    throw new AppError('FORBIDDEN');
  return section;
}
async function view(actor: Principal, row: Form) {
  const section = await visible(actor, row);
  const course = await db.courses.findById(section.courseId, 'code title').lean();
  const term = await db.terms.findById(section.termId, 'code').lean();
  const status = windowState(row.opensAt, row.closesAt);
  const marker =
    actor.user.role === 'STUDENT'
      ? !!(await db.qaParticipation.exists({ formId: row._id, studentId: actor.user._id }))
      : undefined;
  const count =
    actor.user.role !== 'STUDENT' && status === 'CLOSED'
      ? await db.qaAnswers.countDocuments({ formId: row._id })
      : null;
  const suppressed = count === null || count < Math.max(5, row.minimum);
  return {
    id: String(row._id),
    offeringId: String(row.offeringId),
    termId: String(section.termId),
    termCode: term?.code ?? '',
    courseCode: course?.code ?? '',
    courseTitle: course?.title ?? '',
    section: section.section,
    opensAt: row.opensAt.toISOString(),
    closesAt: row.closesAt.toISOString(),
    questions: row.questions.map(({ key, label }) => ({ key, label })),
    minimum: row.minimum,
    version: row.version,
    status,
    ...(marker !== undefined
      ? { submitted: marker }
      : { responseCount: suppressed ? null : count, suppressed }),
  };
}
export async function createQaForm({ actor, input, requestId }: Cmd<z.infer<typeof formCreate>>) {
  requireAdmin(actor);
  const section = await offering(input.offeringId);
  return withTransaction(async (session) => {
    await lockTerm(String(section.termId), session);
    await lockIdentity(actor, session);
    await editableTerm(String(section.termId), session);
    await offering(input.offeringId, session);
    if (await db.qaForms.exists({ offeringId: input.offeringId }).session(session))
      throw new AppError('DUPLICATE');
    const row = await new db.qaForms({
      ...input,
      opensAt: new Date(input.opensAt),
      closesAt: new Date(input.closesAt),
    }).save({ session });
    await audit(session, actor, requestId, row, 'qa.form.create');
    return { id: String(row._id), version: row.version };
  });
}
export async function updateQaForm(
  { actor, input, requestId, version }: Cmd<z.infer<typeof formUpdate>>,
  id: string,
) {
  requireAdmin(actor);
  const current = await form(id);
  const section = await offering(String(current.offeringId));
  return withTransaction(async (session) => {
    await lockTerm(String(section.termId), session);
    await lockIdentity(actor, session);
    await editableTerm(String(section.termId), session);
    const row = await form(id, session);
    if (version !== undefined && input.version !== undefined && version !== input.version)
      throw new AppError('VALIDATION_FAILED');
    checkVersion(row.version, version ?? input.version);
    if (
      new Date() >= row.opensAt ||
      (await db.qaParticipation.exists({ formId: row._id }).session(session))
    )
      throw new AppError('CONFLICT', 'Forms are locked once opened or answered.');
    const opensAt = input.opensAt ? new Date(input.opensAt) : row.opensAt;
    const closesAt = input.closesAt ? new Date(input.closesAt) : row.closesAt;
    if (opensAt >= closesAt)
      throw new AppError('VALIDATION_FAILED', 'Closing time must follow opening time.');
    row.set({
      opensAt,
      closesAt,
      ...(input.questions && { questions: input.questions }),
      ...(input.minimum !== undefined && { minimum: input.minimum }),
      version: row.version + 1,
    });
    await row.save({ session });
    await audit(session, actor, requestId, row, 'qa.form.update');
    return { id: String(row._id), version: row.version };
  });
}
export async function listQaForms(actor: Principal, input: z.infer<typeof formSearch>) {
  requireReader(actor);
  const where = {
    ...(input.termId && { termId: input.termId }),
    ...(input.offeringId && { _id: input.offeringId }),
    ...(actor.user.role === 'TEACHER' && { teacherId: actor.user._id }),
  };
  let sections = await db.offerings.find(where, '_id').lean();
  if (
    input.offeringId &&
    actor.user.role === 'TEACHER' &&
    !sections.length &&
    (await db.offerings.exists({ _id: input.offeringId }))
  )
    throw new AppError('FORBIDDEN');
  if (actor.user.role === 'STUDENT') {
    const enrolled = await db.enrollments
      .find(
        {
          studentId: actor.user._id,
          status: 'ENROLLED',
          offeringId: { $in: sections.map((s) => s._id) },
        },
        'offeringId',
      )
      .lean();
    const ids = new Set(enrolled.map((e) => String(e.offeringId)));
    sections = sections.filter((s) => ids.has(String(s._id)));
  }
  const rows = await db.qaForms
    .find({ offeringId: { $in: sections.map((s) => s._id) } })
    .sort({ createdAt: -1, _id: 1 })
    .lean();
  const filtered = input.status
    ? rows.filter((r) => windowState(r.opensAt, r.closesAt) === input.status)
    : rows;
  const paged = filtered.slice((input.page - 1) * input.pageSize, input.page * input.pageSize);
  return { data: await Promise.all(paged.map((r) => view(actor, r))), total: filtered.length };
}
export async function getQaForm(actor: Principal, id: string) {
  requireReader(actor);
  return view(actor, await form(id));
}
export async function submitQaResponse(
  { actor, input }: Cmd<z.infer<typeof responseInput>>,
  id: string,
) {
  requireStudent(actor);
  const existing = await form(id);
  const section = await offering(String(existing.offeringId));
  return withTransaction(async (session) => {
    await lockTerm(String(section.termId), session);
    await lockIdentity(actor, session);
    const row = await form(id, session);
    if (windowState(row.opensAt, row.closesAt) !== 'OPEN') throw new AppError('WINDOW_CLOSED');
    await visible(actor, row, session);
    const keys = new Set(row.questions.map((q) => q.key));
    if (input.ratings.length !== keys.size || input.ratings.some((r) => !keys.has(r.key)))
      throw new AppError('VALIDATION_FAILED', 'Answer every question exactly once.');
    if (
      await db.qaParticipation
        .exists({ formId: row._id, studentId: actor.user._id })
        .session(session)
    )
      throw new AppError('DUPLICATE');
    await new db.qaParticipation({ formId: row._id, studentId: actor.user._id }).save({ session });
    await new db.qaAnswers({ formId: row._id, ratings: input.ratings }).save({ session });
    return { formId: id, submitted: true };
  });
}
export async function getQaSummary(actor: Principal, id: string) {
  if (actor.user.role !== 'ADMIN' && actor.user.role !== 'TEACHER') throw new AppError('FORBIDDEN');
  const row = await form(id);
  const section = await offering(String(row.offeringId));
  requireSummary(actor, section.teacherId);
  if (windowState(row.opensAt, row.closesAt) !== 'CLOSED')
    throw new AppError('CONFLICT', 'Feedback is available after the window closes.');
  const formId = new Types.ObjectId(id);
  const responseCount = await db.qaAnswers.countDocuments({ formId });
  if (responseCount < Math.max(5, row.minimum))
    return {
      formId: id,
      suppressed: true,
      responseCount: null,
      averages: null,
      distribution: null,
    };
  const grouped = await db.qaAnswers.aggregate<{
    _id: { key: string; value: number };
    count: number;
  }>([
    { $match: { formId } },
    { $unwind: '$ratings' },
    { $group: { _id: { key: '$ratings.key', value: '$ratings.value' }, count: { $sum: 1 } } },
  ]);
  const averages: Record<string, string> = {};
  const distribution: Record<string, Record<string, number>> = {};
  const counts: Record<string, number> = {};
  for (const question of row.questions) {
    const histogram: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
    for (const g of grouped)
      if (g._id.key === question.key) histogram[String(g._id.value)] = g.count;
    const n = Object.values(histogram).reduce((a, b) => a + b, 0);
    const total = Object.entries(histogram).reduce((a, [k, v]) => a + Number(k) * v, 0);
    counts[question.key] = n;
    averages[question.key] = n ? roundHalfUp(new Decimal(total).div(n)) : '0.00';
    distribution[question.key] = histogram;
  }
  return { formId: id, suppressed: false, responseCount, averages, distribution, counts };
}
