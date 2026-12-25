import 'server-only';
import { mongo, type ClientSession, type InferSchemaType } from 'mongoose';
import { z } from 'zod';
import { withTransaction } from '@/lib/db/transaction';
import { AppError } from '@/lib/http/errors';
import { idempotentCreate } from '@/lib/http/idempotency';
import { lockIdentity } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import { checkVersion } from '@/modules/catalog/policy';
import { editableTerm, lockTerm } from '@/modules/terms/repo';
import {
  caseSearch,
  createInput,
  decisionInput,
  eventInput,
  safeChanges,
  triageInput,
} from './dto';
import { caseScope, requireAdmin, requireStudent, requireTriage } from './policy';
import { db, getCase, requireAssignee } from './repo';
import type { caseSchema } from './schema';
type Cmd<T> = { actor: Principal; input: T; requestId: string; version?: number | undefined };
type Case = InferSchemaType<typeof caseSchema> & { _id: import('@/lib/db').DocumentId };
function view(row: Case, student: boolean) {
  return {
    id: String(row._id),
    caseNo: row.caseNo,
    studentId: String(row.studentId),
    type: row.type,
    subject: row.subject,
    details: row.details,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    enrollmentId: row.enrollmentId ? String(row.enrollmentId) : null,
    changes: row.changes ?? null,
    ...(!student && {
      departmentId: String(row.departmentId),
      assigneeId: row.assigneeId ? String(row.assigneeId) : null,
    }),
  };
}
function checkAccess(actor: Principal, row: Case) {
  const scope = caseScope(actor);
  if ('studentId' in scope && scope.studentId !== String(row.studentId))
    throw new AppError('NOT_FOUND');
  if ('departmentId' in scope && scope.departmentId !== String(row.departmentId))
    throw new AppError('FORBIDDEN');
}
function open(row: Case) {
  if (row.status === 'APPROVED' || row.status === 'REJECTED') throw new AppError('CONFLICT');
}
async function audit(
  session: ClientSession,
  actor: Principal,
  requestId: string,
  row: Case,
  action: string,
  diff: object = {},
) {
  await new db.audit({
    actorId: actor.user._id,
    requestId,
    entity: 'cases',
    entityId: row._id,
    action,
    sanitizedDiff: diff,
  }).save({ session });
}
async function event(
  session: ClientSession,
  actor: Principal,
  row: Case,
  text: string,
  visibility: 'PUBLIC' | 'INTERNAL',
) {
  await new db.caseEvents({
    caseId: row._id,
    actorId: actor.user._id,
    stage: row.status,
    visibility,
    text,
  }).save({ session });
}
async function notify(
  session: ClientSession,
  row: Case,
  key: string,
  kind: string,
  recipients = [row.studentId],
) {
  await new db.outbox({
    eventKey: key,
    kind,
    resourceId: row._id,
    recipientIds: [...new Map(recipients.map((r) => [String(r), r])).values()],
    state: 'PENDING',
    attempts: 0,
    nextRunAt: new Date(),
  }).save({ session });
}
function expected(header: number | undefined, body: number | undefined) {
  if (header !== undefined && body !== undefined && header !== body)
    throw new AppError('VALIDATION_FAILED');
  return header ?? body;
}
export async function listCases(actor: Principal, input: z.infer<typeof caseSearch>) {
  const scope = caseScope(actor, input.departmentId);
  if (actor.user.role === 'STUDENT' && input.assigneeId) throw new AppError('FORBIDDEN');
  const where = {
    ...scope,
    ...(input.type && { type: input.type }),
    ...(input.status && { status: input.status }),
    ...(input.assigneeId && { assigneeId: input.assigneeId }),
  };
  const [rows, total] = await Promise.all([
    db.cases
      .find(where)
      .sort({ createdAt: -1, _id: 1 })
      .skip((input.page - 1) * input.pageSize)
      .limit(input.pageSize)
      .lean(),
    db.cases.countDocuments(where),
  ]);
  return { data: rows.map((r) => view(r, actor.user.role === 'STUDENT')), total };
}
export async function getCaseDetail(actor: Principal, id: string) {
  caseScope(actor);
  const row = await getCase(id);
  checkAccess(actor, row);
  const student = actor.user.role === 'STUDENT';
  const events = await db.caseEvents
    .find({ caseId: row._id, ...(student && { visibility: 'PUBLIC' }) })
    .sort({ createdAt: 1, _id: 1 })
    .lean();
  return {
    ...view(row, student),
    events: events.map((e) => ({
      id: String(e._id),
      stage: e.stage,
      visibility: e.visibility,
      text: e.text,
      createdAt: e.createdAt.toISOString(),
      ...(!student && { actorId: String(e.actorId) }),
    })),
  };
}
export async function createCase({ actor, input, requestId }: Cmd<z.infer<typeof createInput>>) {
  requireStudent(actor);
  return withTransaction(async (session) => {
    const student = await lockIdentity(actor, session);
    if (!student?.departmentId) throw new AppError('FORBIDDEN');
    const counter = await db.counters.findOneAndUpdate(
      { namespace: 'case' },
      { $inc: { value: 1, version: 1 } },
      { session, returnDocument: 'after', upsert: true },
    );
    const row = await new db.cases({
      ...input,
      studentId: student._id,
      departmentId: student.departmentId,
      caseNo: `CASE-${String(counter.value).padStart(6, '0')}`,
      status: 'PENDING',
    }).save({ session });
    await event(session, actor, row, 'Information correction request received.', 'PUBLIC');
    await audit(session, actor, requestId, row, 'cases.create', { type: row.type });
    return view(row, true);
  });
}
export async function addCaseNote(
  { actor, input, requestId }: Cmd<z.infer<typeof eventInput>>,
  id: string,
) {
  caseScope(actor);
  if (actor.user.role === 'STUDENT' && input.visibility !== 'PUBLIC')
    throw new AppError('FORBIDDEN');
  return withTransaction(async (session) => {
    await lockIdentity(actor, session);
    const row = await getCase(id, session);
    checkAccess(actor, row);
    open(row);
    if (actor.user.role === 'STUDENT') {
      if (row.status !== 'NEEDS_INFO')
        throw new AppError('CONFLICT', 'A reply is not currently requested.');
      row.status = 'PENDING';
    }
    row.version += 1;
    await row.save({ session });
    await event(session, actor, row, input.text, input.visibility);
    await audit(session, actor, requestId, row, 'cases.note', {
      visibility: input.visibility,
      version: row.version,
    });
    if (input.visibility === 'PUBLIC')
      await notify(session, row, `case-update:${id}:${String(row.version)}`, 'CASE_UPDATED');
    return view(row, actor.user.role === 'STUDENT');
  });
}
export async function triageCase(
  { actor, input, requestId, version }: Cmd<z.infer<typeof triageInput>>,
  id: string,
) {
  if (actor.user.role !== 'ADMIN' && actor.user.role !== 'STAFF') throw new AppError('FORBIDDEN');
  return withTransaction(async (session) => {
    await lockIdentity(actor, session);
    const row = await getCase(id, session);
    requireTriage(actor, String(row.departmentId));
    open(row);
    checkVersion(row.version, expected(version, input.version));
    if (input.assigneeId)
      await requireAssignee(input.assigneeId, String(row.departmentId), session);
    if (input.status) row.status = input.status;
    if (input.assigneeId !== undefined) row.set('assigneeId', input.assigneeId ?? undefined);
    row.version += 1;
    await row.save({ session });
    await event(session, actor, row, input.note ?? 'Case routing updated.', input.visibility);
    await audit(session, actor, requestId, row, 'cases.triage', {
      status: row.status,
      version: row.version,
      visibility: input.visibility,
    });
    if (input.visibility === 'PUBLIC')
      await notify(session, row, `case-update:${id}:${String(row.version)}`, 'CASE_UPDATED');
    return view(row, false);
  });
}
const decisionResult = z.object({
  id: z.string(),
  status: z.enum(['APPROVED', 'REJECTED']),
  version: z.number(),
});
export async function decideCase(
  { actor, input, requestId, version }: Cmd<z.infer<typeof decisionInput>>,
  id: string,
  key: string | null,
) {
  requireAdmin(actor);
  const requiredVersion = expected(version, input.version);
  if (requiredVersion === undefined) throw new AppError('PRECONDITION_REQUIRED');
  const attempt = idempotentCreate(
    actor.user._id,
    `/api/v1/cases/${id}/decide`,
    key,
    { ...input, version: requiredVersion },
    decisionResult,
    200,
  );
  const old = await attempt.replay();
  if (old) return old;
  const initial = await getCase(id);
  let termId: string | undefined;
  if (initial.type === 'WITHDRAWAL' && initial.enrollmentId && input.decision === 'APPROVE') {
    const enrollment = await db.enrollments.findById(initial.enrollmentId).lean();
    if (!enrollment) throw new AppError('CONFLICT');
    termId = String(enrollment.termId);
  }
  try {
    return await withTransaction(async (session) => {
      if (termId) await lockTerm(termId, session);
      await lockIdentity(actor, session);
      const replay = await attempt.replay(session);
      if (replay) return replay;
      const row = await getCase(id, session);
      open(row);
      checkVersion(row.version, requiredVersion);
      let recipients = [row.studentId];
      let diff: object = { decision: input.decision };
      if (input.decision === 'APPROVE' && row.type === 'WITHDRAWAL') {
        if (!row.enrollmentId || !termId) throw new AppError('CONFLICT');
        await editableTerm(termId, session);
        const enrollment = await db.enrollments
          .findOne({ _id: row.enrollmentId, studentId: row.studentId, termId })
          .session(session);
        if (
          !enrollment ||
          enrollment.status !== 'ENROLLED' ||
          (await db.results.exists({ enrollmentId: row.enrollmentId }).session(session))
        )
          throw new AppError('CONFLICT');
        const section = await db.offerings.findOneAndUpdate(
          { _id: enrollment.offeringId, occupied: { $gt: 0 } },
          { $inc: { occupied: -1, version: 1 } },
          { session, returnDocument: 'after' },
        );
        if (!section) throw new AppError('CONFLICT');
        enrollment.status = 'WITHDRAWN';
        enrollment.set('withdrawnAt', new Date());
        enrollment.version += 1;
        await enrollment.save({ session });
        recipients = [row.studentId, section.teacherId];
      }
      if (input.decision === 'APPROVE' && row.type === 'INFO_CORRECTION') {
        const changes = safeChanges.safeParse(row.changes?.toObject());
        if (!changes.success)
          throw new AppError('VALIDATION_FAILED', 'Invalid requested profile changes.');
        const student = await db.users
          .findOne({ _id: row.studentId, role: 'STUDENT' })
          .session(session);
        if (!student) throw new AppError('NOT_FOUND');
        const before = {
          ...('fullName' in changes.data && { fullName: student.fullName }),
          ...('phone' in changes.data && { phone: student.phone ?? '' }),
          ...('address' in changes.data && { address: student.address ?? '' }),
        };
        student.set(changes.data);
        student.version += 1;
        await student.save({ session });
        diff = { decision: input.decision, before, after: changes.data };
      }
      row.status = input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      row.decisionBy = actor.user._id;
      row.set('decidedAt', new Date());
      row.version += 1;
      await row.save({ session });
      await event(
        session,
        actor,
        row,
        input.note || (row.status === 'APPROVED' ? 'Request approved.' : 'Request rejected.'),
        'PUBLIC',
      );
      await audit(session, actor, requestId, row, 'cases.decide', diff);
      await notify(
        session,
        row,
        `case-decided:${id}`,
        row.type === 'WITHDRAWAL' && row.status === 'APPROVED'
          ? 'WITHDRAWAL_APPROVED'
          : 'CASE_DECIDED',
        recipients,
      );
      return attempt.save({ id, status: row.status, version: row.version }, requestId, session);
    });
  } catch (error) {
    if (
      error instanceof mongo.MongoError &&
      (error.hasErrorLabel('UnknownTransactionCommitResult') ||
        (error instanceof mongo.MongoServerError && error.code === 11000))
    ) {
      const replay = await attempt.replay();
      if (replay) return replay;
    }
    throw error;
  }
}
