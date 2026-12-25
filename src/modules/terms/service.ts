import 'server-only';
import mongoose, { mongo, Types, type ClientSession, type InferSchemaType } from 'mongoose';
import type { DocumentId } from '@/lib/db';
import { withTransaction } from '@/lib/db/transaction';
import { models as db } from '@/lib/db/modelRegistry';
import { AppError, DependencyConflict } from '@/lib/http/errors';
import { idempotentCreate } from '@/lib/http/idempotency';
import { utcToCampus } from '@/lib/time';
import { lockIdentity } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import { checkVersion, requireManager } from '@/modules/catalog/policy';
import { getSettings } from '@/modules/catalog/service';
import { program } from '@/modules/users/repo';
import { rolloverResult, term as termSchemaDto } from './dto';
import type {
  Advancement,
  OfferingCreate,
  OfferingDto,
  OfferingEdit,
  OfferingSearch,
  TermCreate,
  TermDto,
  TermSearch,
  WindowDto,
  WindowSearch,
  WindowWrite,
} from './dto';
import { invalid, offeringScope, visibleTerms, windowScope, windowStatus } from './policy';
import * as repo from './repo';
import type { offeringSchema, termSchema, windowSchema } from './schema';

type Row = { _id: DocumentId };
type Command<T = unknown> = {
  actor: Principal;
  requestId: string;
  input: T;
  version: number | undefined;
};
type Audit = ReturnType<typeof repo.auditor>;
function termDto(t: Row & InferSchemaType<typeof termSchema>): TermDto {
  const { code, startDate, endDate, timezone, status, version } = t;
  return {
    id: String(t._id),
    code,
    startDate,
    endDate,
    timezone,
    status,
    policyId: String(t.policyId),
    version,
  };
}
function offeringDto(o: Row & InferSchemaType<typeof offeringSchema>): OfferingDto {
  const { semesterNo, section, capacity, occupied, credits, status, version } = o;
  return {
    id: String(o._id),
    termId: String(o.termId),
    programId: String(o.programId),
    departmentId: String(o.departmentId),
    courseId: String(o.courseId),
    teacherId: String(o.teacherId),
    semesterNo,
    section,
    capacity,
    occupied,
    credits,
    status,
    version,
  };
}
function windowDto(
  w: Row & InferSchemaType<typeof windowSchema>,
  term: Pick<TermDto, 'timezone' | 'status'>,
  now: Date,
): WindowDto {
  return {
    id: String(w._id),
    termId: String(w.termId),
    programId: String(w.programId),
    timezone: term.timezone,
    opensAt: w.opensAt.toISOString(),
    closesAt: w.closesAt.toISOString(),
    status: windowStatus(term.status, w, now),
    version: w.version,
  };
}

export async function listTerms(actor: Principal, query: TermSearch) {
  const { rows, total } = await repo.terms(query, visibleTerms(actor));
  return { data: rows.map(termDto), total };
}
export async function listOfferings(actor: Principal, query: OfferingSearch) {
  const scope = offeringScope(actor, query);
  if (!scope) return { data: [], total: 0 };
  const { rows, total } = await repo.offerings(query, scope);
  return { data: rows.map(offeringDto), total };
}
export async function listWindows(actor: Principal, query: WindowSearch) {
  const { rows, terms, total } = await repo.windows(query, windowScope(actor, query));
  const now = new Date();
  return {
    data: rows.map((w) => {
      const term = terms.get(String(w.termId));
      if (!term) throw new AppError('INTERNAL_ERROR');
      return windowDto(w, term, now);
    }),
    total,
  };
}

async function write<T>(
  { actor, requestId }: Command,
  termId: string,
  run: (session: ClientSession, audit: Audit) => Promise<T>,
  global = false,
) {
  requireManager(actor);
  try {
    return await withTransaction(async (session) => {
      await repo.lockTerm(termId, session);
      if (global) await repo.lockTerm('global', session);
      await lockIdentity(actor, session);
      return run(session, repo.auditor(session, actor.user._id, requestId));
    });
  } catch (error) {
    if (!(error instanceof mongo.MongoServerError) || error.code !== 11000) throw error;
    if (error.message.includes('uq_terms_code'))
      throw new AppError('DUPLICATE', 'That term code is already in use.', {
        code: 'Choose a unique term code.',
      });
    if (error.message.includes('uq_offerings_'))
      throw new AppError(
        'DUPLICATE',
        'This course and section already exist for that term and program.',
        { section: 'Choose a unique section.' },
      );
    throw new AppError('CONFLICT', 'The term changed concurrently. Refresh and try again.');
  }
}
async function requirePolicy(id: string, session: ClientSession) {
  const policy = await repo.policy(id, session);
  if (!policy) invalid('policyId', 'Select an existing policy revision.');
  return policy;
}
export function createTerm(cmd: Command<TermCreate>) {
  const id = new Types.ObjectId().toString();
  return write(cmd, id, async (session, audit) => {
    const { input } = cmd;
    await requirePolicy(input.policyId, session);
    const timezone = input.timezone ?? (await getSettings(session)).timezone;
    const row = await repo.addTerm(id, input, timezone, session);
    await audit('terms', row, 'create', { code: row.code });
    return termDto(row);
  });
}
export function activateTerm(cmd: Command, id: string) {
  return write(
    cmd,
    id,
    async (session, audit) => {
      const row = await repo.editableTerm(id, session);
      if (cmd.version !== undefined) checkVersion(row.version, cmd.version);
      if (row.status !== 'DRAFT')
        throw new AppError('CONFLICT', 'Only draft terms can be activated.');
      const active = await repo.activeTerm(session);
      if (active)
        throw new AppError(
          'CONFLICT',
          `${active.code} is already active. Close it before activating another term.`,
        );
      const policy = await requirePolicy(String(row.policyId), session);
      row.status = 'ACTIVE';
      row.version++;
      await row.save({ session });
      await audit('terms', row, 'activate', {
        policyId: String(policy._id),
        revision: policy.revision,
        timezone: row.timezone,
      });
      return termDto(row);
    },
    true,
  );
}
export async function closeTerm(cmd: Command, id: string, key: string | null) {
  requireManager(cmd.actor);
  const attempt = idempotentCreate(
    cmd.actor.user._id,
    `/api/v1/terms/${id}/close`,
    key,
    { version: cmd.version ?? null },
    termSchemaDto,
    200,
  );
  const replay = await attempt.replay();
  if (replay) return replay;
  return write(
    cmd,
    id,
    async (session, audit) => {
      const old = await attempt.replay(session);
      if (old) return old;
      const row = await repo.editableTerm(id, session);
      checkVersion(row.version, cmd.version);
      if (row.status !== 'ACTIVE')
        throw new AppError('CONFLICT', 'Only active terms can be closed.');
      const counts = await repo.readiness(row._id, session);
      const { missing, pending } = await repo.closureBlockers(row._id, session);
      const blockers = {
        ...counts,
        missingResults: missing.reduce((n, item) => n + item.count, 0),
        pendingWithdrawals: pending.length,
      };
      if (
        counts.draftSlots ||
        counts.draftInvoices ||
        counts.unpublishedPlans ||
        counts.openWithdrawalCases ||
        blockers.missingResults ||
        blockers.pendingWithdrawals
      )
        throw new DependencyConflict(
          'Cannot close this term until its blockers are resolved.',
          blockers,
        );
      row.status = 'CLOSED';
      row.closedAt = mongoose.now();
      row.closedBy = cmd.actor.user._id;
      row.version++;
      await row.save({ session });
      await audit('terms', row, 'close', { status: row.status, policyId: String(row.policyId) });
      return attempt.save(termDto(row), cmd.requestId, session);
    },
    true,
  );
}

async function requireProgram(id: string, session: ClientSession, semesterNo?: number) {
  const row = await program(id, session);
  if (!row) invalid('programId', 'Select an active program.');
  if (semesterNo !== undefined && semesterNo > row.totalSemesters)
    invalid('semesterNo', 'Choose a semester in this program.');
  return row;
}
export function advanceStudentSemesters(cmd: Command<Advancement>, id: string) {
  return write(
    cmd,
    id,
    async (session, audit) => {
      const term = await repo.editableTerm(id, session);
      const { programId, fromSemesterNo } = cmd.input;
      const { totalSemesters } = await requireProgram(programId, session);
      if (fromSemesterNo > totalSemesters)
        invalid('fromSemesterNo', 'Choose a semester in this program.');
      const active = await repo.activeTerm(session);
      const window = active && (await repo.windowFor(active._id, programId, session));
      if (window && windowStatus('ACTIVE', window, new Date()) === 'OPEN')
        throw new AppError(
          'CONFLICT',
          'Registration is open for this program. Wait until the enrollment window closes.',
        );
      const { modifiedCount: advanced } = await repo.advance(cmd.input, totalSemesters, session);
      await audit('terms', term, 'advance-semesters', { programId, fromSemesterNo, advanced });
      return { termId: id, programId, fromSemesterNo, advanced };
    },
    true,
  );
}

async function validateOffering(
  { programId, courseId, semesterNo, teacherId }: OfferingCreate,
  session: ClientSession,
) {
  const degree = await requireProgram(programId, session, semesterNo);
  const course = await repo.activeCourse(courseId, session);
  if (!course || !degree.departmentId.equals(course.departmentId))
    invalid('courseId', 'Choose an active course in the program’s department.');
  if (!(await repo.activeTeacher(teacherId, session)))
    invalid('teacherId', 'Choose an active teacher.');
  return { departmentId: degree.departmentId, credits: course.creditHours };
}
export function createOffering(cmd: Command<OfferingCreate>) {
  const { input } = cmd;
  return write(cmd, input.termId, async (session, audit) => {
    await repo.editableTerm(input.termId, session);
    const { departmentId, credits } = await validateOffering(input, session);
    const row = await repo.addOffering(input, departmentId, credits, session);
    await audit('offerings', row, 'create', { termId: input.termId });
    return offeringDto(row);
  });
}
async function changeOffering(
  cmd: Command,
  id: string,
  apply: (
    row: Awaited<ReturnType<typeof repo.getOffering>>,
    session: ClientSession,
  ) => Promise<void>,
  action: 'update' | 'publish',
) {
  requireManager(cmd.actor);
  const termId = await repo.offeringTerm(id);
  return write(cmd, termId, async (session, audit) => {
    await repo.editableTerm(termId, session);
    const row = await repo.getOffering(id, termId, session);
    if (action === 'update' || cmd.version !== undefined) checkVersion(row.version, cmd.version);
    await apply(row, session);
    row.version++;
    const fields = row.modifiedPaths();
    await row.save({ session });
    await audit('offerings', row, action, { termId, fields });
    return offeringDto(row);
  });
}
export function updateOffering(cmd: Command<OfferingEdit>, id: string) {
  return changeOffering(
    cmd,
    id,
    async (row, session) => {
      const { input } = cmd;
      if (row.status === 'ARCHIVED')
        throw new AppError('CONFLICT', 'An archived offering cannot be edited.');
      if (row.status === 'PUBLISHED') {
        if (input.teacherId || input.section || input.capacity === undefined)
          throw new AppError('CONFLICT', 'Only capacity can change after publication.');
        if (input.capacity < row.occupied)
          throw new AppError(
            'CONFLICT',
            `Capacity cannot be below the roster of ${String(row.occupied)} students.`,
          );
        if (input.capacity > row.capacity)
          await repo.checkSchedule(row, input.capacity, false, session);
      } else if (input.teacherId && !(await repo.activeTeacher(input.teacherId, session)))
        invalid('teacherId', 'Choose an active teacher.');
      row.set(input);
    },
    'update',
  );
}
export function publishOffering(cmd: Command, id: string) {
  return changeOffering(
    cmd,
    id,
    async (row, session) => {
      if (row.status !== 'DRAFT')
        throw new AppError('CONFLICT', 'Only draft offerings can be published.');
      if (row.capacity < 1 || row.capacity < row.occupied)
        throw new AppError('CONFLICT', 'The offering needs enough seats for its roster.');
      const { credits } = await validateOffering(offeringDto(row), session);
      await repo.checkSchedule(row, row.capacity, true, session);
      row.credits = credits;
      row.status = 'PUBLISHED';
    },
    'publish',
  );
}
export function upsertWindow(cmd: Command<WindowWrite>) {
  const { termId, programId, opensAt, closesAt } = cmd.input;
  return write(cmd, termId, async (session, audit) => {
    const term = await repo.editableTerm(termId, session);
    if (term.status !== 'ACTIVE')
      throw new AppError('CONFLICT', 'Activate the term before configuring enrollment.');
    await requireProgram(programId, session);
    if (utcToCampus(new Date(closesAt), term.timezone).date > term.endDate)
      invalid('closesAt', `The window must close by ${term.endDate} (${term.timezone}).`);
    const row =
      (await repo.windowFor(term._id, programId, session)) ?? repo.newWindow(term._id, programId);
    const created = row.isNew;
    if (cmd.version !== undefined) checkVersion(created ? 0 : row.version, cmd.version);
    row.set({ opensAt, closesAt });
    if (!created) row.version++;
    await row.save({ session });
    await audit('windows', row, created ? 'create' : 'update', {
      termId,
      programId,
      opensAt,
      closesAt,
    });
    return { data: windowDto(row, term, new Date()), created };
  });
}

export async function termReadiness(actor: Principal, id: string) {
  requireManager(actor);
  const term = await db.terms.findById(id, '_id').lean();
  if (!term) throw new AppError('NOT_FOUND');
  return repo.readiness(term._id);
}

export async function rolloverTerm(
  cmd: Command<{ targetTermId: string }>,
  id: string,
  key: string | null,
) {
  requireManager(cmd.actor);
  const { targetTermId } = cmd.input;
  const attempt = idempotentCreate(
    cmd.actor.user._id,
    `/api/v1/terms/${id}/rollover`,
    key,
    cmd.input,
    rolloverResult,
    200,
  );
  const old = await attempt.replay();
  if (old) return old;
  if (id === targetTermId) throw new AppError('CONFLICT', 'Choose a different target term.');
  return withTransaction(async (session) => {
    for (const termId of [id, targetTermId].sort()) await repo.lockTerm(termId, session);
    await lockIdentity(cmd.actor, session);
    const replay = await attempt.replay(session);
    if (replay) return replay;
    const source = await db.terms.findById(id).session(session).lean();
    const target = await db.terms.findById(targetTermId).session(session);
    if (!source || !target) throw new AppError('NOT_FOUND');
    if (target.status !== 'DRAFT')
      throw new AppError('CONFLICT', 'The target term must be a draft.');
    if (await db.offerings.exists({ termId: target._id }).session(session))
      throw new AppError('CONFLICT', 'The target term must not contain offerings.');
    if (await db.results.exists({ termId: target._id }).session(session))
      throw new AppError('CONFLICT', 'The target term contains historical results.');
    const offerings = await db.offerings
      .find({ termId: source._id, status: { $ne: 'ARCHIVED' } })
      .session(session)
      .lean();
    for (const row of offerings) {
      const conflict = await db.offerings
        .exists({
          termId: target._id,
          courseId: row.courseId,
          programId: row.programId,
          section: row.section,
        })
        .session(session);
      if (conflict) throw new AppError('CONFLICT', 'The target contains a conflicting offering.');
      await new db.offerings({
        termId: target._id,
        courseId: row.courseId,
        programId: row.programId,
        departmentId: row.departmentId,
        semesterNo: row.semesterNo,
        teacherId: row.teacherId,
        section: row.section,
        capacity: row.capacity,
        credits: row.credits,
        occupied: 0,
        status: 'DRAFT',
      }).save({ session });
    }
    target.policyId = source.policyId;
    target.version++;
    await target.save({ session });
    await repo.auditor(session, cmd.actor.user._id, cmd.requestId)('terms', target, 'rollover', {
      sourceTermId: id,
      copied: offerings.length,
    });
    return attempt.save(
      { id: targetTermId, sourceTermId: id, copied: offerings.length },
      cmd.requestId,
      session,
    );
  });
}
