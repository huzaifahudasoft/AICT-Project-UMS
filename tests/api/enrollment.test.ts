import { randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GET as eligible } from '@/app/api/v1/enrollments/eligible/route';
import { GET as list, POST as enroll } from '@/app/api/v1/enrollments/route';
import { POST as withdraw } from '@/app/api/v1/enrollments/[id]/withdrawal/route';
import { GET as mine } from '@/app/api/v1/my/enrollments/route';
import { GET as roster } from '@/app/api/v1/offerings/[id]/roster/route';
import { models as db } from '@/lib/db/modelRegistry';
import * as dto from '@/modules/enrollment/dto';
import * as repo from '@/modules/enrollment/repo';
import * as terms from '@/modules/terms/repo';
import { demoApi } from '../helpers/demoApi';

const requestId = 'enrollment-test';
const request = demoApi(requestId);
const student = 'student01';
const registrar = 'staff.registrar';
const reason = { subject: 'Course withdrawal', details: 'My plans for next term have changed.' };
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const userId = async (login: string) =>
  (await db.users.findOne({ email: `${login}@example.test` }).orFail())._id;

async function seed() {
  const term = await db.terms.findOne({ status: 'ACTIVE' }).lean().orFail();
  const sections = await db.offerings.find({ termId: term._id }).lean();
  const cs = await db.offerings.findOne({ occupied: 9 }).lean().orFail();
  const slots = await db.slots.find({ termId: term._id }).lean();
  return { term, sections, cs, slots, owner: await userId(student) };
}
let demo: Awaited<ReturnType<typeof seed>>;
let f: Awaited<ReturnType<typeof fixture>>;
beforeAll(async () => {
  demo = await seed();
});

async function fixture() {
  const termId = new Types.ObjectId();
  await db.terms.updateOne({ status: 'ACTIVE' }, { status: 'CLOSED' });
  await db.terms.create({ ...demo.term, _id: termId, code: `T-${String(termId)}` });
  const sections = demo.sections.map((s) => ({
    ...s,
    _id: new Types.ObjectId(),
    termId,
    occupied: 0,
    capacity: s._id.equals(demo.cs._id) ? 1 : 30,
  }));
  await db.offerings.insertMany(sections);
  const [cs, lab, ee, draft] = [
    sections.find((s) => s.capacity === 1),
    sections.find((s) => s.credits === 2),
    sections.find((s) => !s.departmentId.equals(demo.cs.departmentId)),
    sections.find((s) => s.status === 'DRAFT'),
  ];
  if (!cs || !lab || !ee || !draft) throw new Error('Missing section fixtures');
  await db.slots.insertMany(
    demo.slots.map((slot) => ({
      ...slot,
      _id: new Types.ObjectId(),
      termId,
      offeringId: slot.offeringId.equals(demo.cs._id) ? cs._id : lab._id,
    })),
  );
  const opensAt = mongoose.now();
  const closesAt = mongoose.now();
  opensAt.setTime(Date.now() - 60_000);
  closesAt.setTime(Date.now() + 60_000);
  const window = await db.windows.create({ opensAt, closesAt, termId, programId: cs.programId });
  return {
    termId: String(termId),
    cs: String(cs._id),
    lab: String(lab._id),
    ee: String(ee._id),
    draft: String(draft._id),
    eeProgram: ee.programId,
    window,
  };
}
beforeEach(async () => {
  f = await fixture();
});
afterEach(() => {
  vi.useRealTimers();
});

async function submission(offeringId: string, user = student, key: string = randomUUID()) {
  const req = await request('enrollments', user, { body: { offeringId } });
  if (key) req.headers.set('Idempotency-Key', key);
  return req;
}
const post = async (id: string, user = student, key?: string) =>
  enroll(await submission(id, user, key));
const withdrawal = async (id: string, user = student, body: object = reason) =>
  withdraw(await request(`enrollments/${id}/withdrawal`, user, { body }), context(id));
const members = async (id: string, user: string, query = '') =>
  roster(await request(`offerings/${id}/roster?${query}`, user), context(id));
const records = async (user: string, query = '') =>
  list(await request(`enrollments?termId=${f.termId}&${query}`, user));
const choices = async (user = student) => eligible(await request('enrollments/eligible', user));

async function result(response: Response | Promise<Response>, status: number) {
  const res = await response;
  const body: unknown = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(status);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(body).toMatchObject(status < 400 ? { meta: { requestId } } : { error: { requestId } });
  expect(JSON.stringify(body)).not.toMatch(
    /@example|email|phone|address|password|authVersion|recipientIds|MongoServerError|stack|tokenHash/i,
  );
  return body;
}
async function problem(response: Response | Promise<Response>, status: number, code: string) {
  const body = await result(response, status);
  expect(body).toMatchObject({ error: { code } });
  expect(JSON.stringify(body)).not.toMatch(
    /student\d+|Zoya|Karim|rollOrEmpId|plans for next term/i,
  );
}
async function single<T>(res: Response | Promise<Response>, schema: z.ZodType<T>, status = 201) {
  return z.object({ data: schema }).parse(await result(res, status)).data;
}
async function rows<T>(res: Response | Promise<Response>, schema: z.ZodType<T>) {
  return z
    .object({ data: schema.array(), meta: z.object({ total: z.number() }) })
    .parse(await result(res, 200));
}
const register = (id: string, user = student, key?: string) =>
  single(post(id, user, key), dto.confirmedEnrollment);
const history = async (login = student) =>
  rows(mine(await request('my/enrollments', login)), dto.ownEnrollment);
const options = (login = student) => single(choices(login), dto.eligibleOfferings, 200);
async function blocks(id: string, login = student) {
  return (await options(login)).offerings.find((s) => s.offeringId === id)?.blockingReasons;
}

it('guards student endpoints and rejects missing CSRF, keys, invalid IDs and unrecognized inputs', async () => {
  await problem(choices(''), 401, 'UNAUTHENTICATED');
  for (const user of ['admin', 'teacher.ali', registrar]) {
    await problem(choices(user), 403, 'FORBIDDEN');
    await problem(post(f.cs, user), 403, 'FORBIDDEN');
    await problem(mine(await request('my/enrollments', user)), 403, 'FORBIDDEN');
    await problem(withdrawal(f.cs, user), 403, 'FORBIDDEN');
  }
  const req = await submission(f.cs);
  req.headers.delete('x-csrf-token');
  await problem(enroll(req), 403, 'FORBIDDEN');
  await problem(post(f.cs, student, ''), 428, 'PRECONDITION_REQUIRED');
  await problem(post(f.cs, student, 'invalid'), 422, 'VALIDATION_FAILED');
  await problem(post('invalid'), 422, 'VALIDATION_FAILED');
  await problem(
    enroll(
      await request('enrollments', student, {
        body: { offeringId: f.cs, studentId: String(demo.owner) },
      }),
    ),
    422,
    'VALIDATION_FAILED',
  );
  await problem(
    eligible(await request('enrollments/eligible?termId=me', student)),
    422,
    'VALIDATION_FAILED',
  );
  await problem(
    mine(await request(`my/enrollments?studentId=${String(demo.owner)}`, student)),
    422,
    'VALIDATION_FAILED',
  );
  await problem(records('admin', 'role=TEACHER'), 422, 'VALIDATION_FAILED');
  await problem(members('invalid', 'admin'), 422, 'VALIDATION_FAILED');
  await problem(members(f.cs, 'admin', 'sort=email'), 422, 'VALIDATION_FAILED');
  await problem(withdrawal('invalid'), 422, 'VALIDATION_FAILED');
  await problem(
    withdrawal(f.cs, student, { ...reason, status: 'APPROVED' }),
    422,
    'VALIDATION_FAILED',
  );
  await problem(withdrawal(f.cs, student, { ...reason, subject: ' ' }), 422, 'VALIDATION_FAILED');
  expect(await db.enrollments.countDocuments({ termId: f.termId })).toBe(0);
});

it('shows all and only live published sections, labels, campus instants, schedules, blockers and credit snapshots', async () => {
  await db.offerings.updateOne({ _id: f.ee }, { semesterNo: 3 });
  const data = await options();
  expect(data).toMatchObject({
    termId: f.termId,
    currentCredits: 0,
    creditCap: 18,
    window: { status: 'OPEN', timezone: 'Asia/Karachi' },
  });
  expect(data.window.opensAt).toMatch(/\+05:00$/);
  expect(Date.parse(data.window.closesAt ?? '')).toBe(f.window.closesAt.getTime());
  expect(data.offerings.map((s) => s.courseCode)).toEqual(['CS201', 'CS202', 'EE201']);
  expect(data.offerings[0]).toMatchObject({
    offeringId: f.cs,
    courseTitle: 'Data Structures',
    teacherName: 'Ali Raza',
    credits: 3,
    section: 'A',
    capacity: 1,
    occupied: 0,
    remainingSeats: 1,
    blockingReasons: [],
    schedule: [
      { kind: 'CLASS', startMin: 540, endMin: 600, roomCode: 'C-12' },
      { kind: 'MIDTERM' },
      { kind: 'FINAL' },
    ],
  });
  expect(data.offerings[2]?.blockingReasons).toEqual(['PROGRAM_MISMATCH', 'SEMESTER_MISMATCH']);
  await problem(post(f.ee), 409, 'CONFLICT');
  await problem(post(f.draft), 409, 'CONFLICT');
  await db.offerings.updateOne({ _id: f.lab }, { semesterNo: 4 });
  await problem(post(f.lab), 409, 'CONFLICT');
  expect((await options('student11')).window).toMatchObject({ status: 'CLOSED', opensAt: null });
  await problem(post(f.ee, 'student11'), 409, 'WINDOW_CLOSED');
  await db.terms.updateOne({ _id: f.termId }, { status: 'CLOSED' });
  await problem(post(f.cs), 409, 'TERM_LOCKED');
  expect(await options()).toMatchObject({
    termId: null,
    offerings: [],
    window: { status: 'CLOSED' },
  });
});

it('re-reads the active student after the guard instead of trusting the initial semester', async () => {
  const login = 'student07';
  const _id = await userId(login);
  const original = terms.offeringTerm;
  const change = vi.spyOn(terms, 'offeringTerm');
  change.mockImplementationOnce(async (id) => {
    await db.users.updateOne({ _id }, { semesterNo: 3 });
    return original(id);
  });
  await problem(post(f.cs, login), 409, 'CONFLICT');
  change.mockImplementationOnce(async (id) => {
    await db.users.updateOne({ _id }, { semesterNo: 2, status: 'SUSPENDED' });
    return original(id);
  });
  await problem(post(f.cs, login), 401, 'UNAUTHENTICATED');
  expect(await db.offerings.findById(f.cs)).toMatchObject({ occupied: 0, version: 1 });
  await db.users.updateOne({ _id }, { status: 'ACTIVE' });
});

it('T03: accepts the exact opening, rejects before it and at or after closing, replays even when closed', async () => {
  await options();
  vi.useFakeTimers({ toFake: ['Date'] });
  const { opensAt, closesAt } = f.window;
  vi.setSystemTime(opensAt.getTime() - 1);
  expect((await options()).window.status).toBe('UPCOMING');
  expect(await blocks(f.cs)).toEqual(['WINDOW_CLOSED']);
  await problem(post(f.cs), 409, 'WINDOW_CLOSED');
  vi.setSystemTime(opensAt);
  const key = randomUUID();
  const first = await register(f.cs, student, key);
  expect(first).toMatchObject({
    offeringId: f.cs,
    courseCode: 'CS201',
    credits: 3,
    status: 'ENROLLED',
  });
  expect((await db.enrollments.findById(first.id).orFail()).enrolledAt.getTime()).toBe(
    opensAt.getTime(),
  );
  vi.setSystemTime(closesAt);
  expect((await options()).window.status).toBe('CLOSED');
  await problem(post(f.lab), 409, 'WINDOW_CLOSED');
  expect(await register(f.cs, student, key)).toEqual(first);
  vi.setSystemTime(closesAt.getTime() + 1);
  await problem(post(f.lab), 409, 'WINDOW_CLOSED');
});

it('T03: serializes two eligible students racing for one seat, committing exactly one confirmation', async () => {
  const a = await submission(f.cs, 'student02');
  const b = await submission(f.cs, 'student10');
  const responses = await Promise.all([enroll(a), enroll(b)]);
  const [winner, loser] = responses.sort((left, right) => left.status - right.status);
  expect(responses.map((r) => r.status)).toEqual([201, 409]);
  const data = await single(winner, dto.confirmedEnrollment);
  await problem(loser, 409, 'CAPACITY_REACHED');
  expect(await db.offerings.findById(f.cs)).toMatchObject({ occupied: 1, version: 2 });
  expect(await db.locks.findOne({ key: `term:${f.termId}` })).toMatchObject({ serial: 1 });
  expect(await db.enrollments.countDocuments({ offeringId: f.cs })).toBe(1);
  const { studentId } = await db.enrollments.findById(data.id).orFail();
  const { data: students } = await rows(members(f.cs, 'teacher.ali'), dto.rosterEntry);
  expect(students).toMatchObject([
    { enrollmentId: data.id, studentId: String(studentId), status: 'ENROLLED' },
  ]);
  expect(
    await db.audit.countDocuments({ entityId: data.id, actorId: studentId, entity: 'enrollments' }),
  ).toBe(1);
  const events = await db.outbox.find({ resourceId: data.id });
  expect(events).toMatchObject([{ kind: 'ENROLLMENT_CONFIRMED', state: 'PENDING', attempts: 0 }]);
  expect(events[0]?.recipientIds.map(String).sort()).toEqual(
    [String(studentId), String(demo.cs.teacherId)].sort(),
  );
  expect(
    await db.idempotency.countDocuments({
      key: { $in: [a.headers.get('Idempotency-Key'), b.headers.get('Idempotency-Key')] },
    }),
  ).toBe(1);
});

it('deduplicates concurrent normalized requests and binds the key to the actor, route and original 201', async () => {
  const key = randomUUID();
  const [first, again] = await Promise.all([
    post(f.lab, student, key),
    post(f.lab.toUpperCase(), student, key),
  ]);
  const body = await result(first, 201);
  expect(await result(again, 201)).toEqual(body);
  const record = await db.idempotency.findOne({ actorId: demo.owner, key }).lean().orFail();
  expect(record).toMatchObject({
    route: '/api/v1/enrollments',
    responseCode: 201,
    safeResponse: body,
  });
  expect(record.bodyHash).toMatch(/^[0-9a-f]{64}$/);
  const replay = await submission(f.lab, student, key);
  replay.headers.set('X-Request-Id', 'retry');
  const reply = await enroll(replay);
  expect(reply.headers.get('X-Request-Id')).toBe('retry');
  expect(await reply.json()).toEqual(body);
  expect(await db.outbox.countDocuments({ resourceId: record.resultId })).toBe(1);
  await problem(post(f.cs, student, key), 409, 'IDEMPOTENCY_KEY_REUSED');
  await problem(post(f.lab), 409, 'DUPLICATE');
  await register(f.lab, 'student02', key);
  expect(await db.offerings.findById(f.lab)).toMatchObject({ occupied: 2, version: 3 });
});

it('rolls back the seat, version, enrollment, audit and outbox if the replay record fails', async () => {
  const key = randomUUID();
  const audits = await db.audit.countDocuments({ entity: 'enrollments' });
  const events = await db.outbox.countDocuments({ kind: 'ENROLLMENT_CONFIRMED' });
  vi.spyOn(db.idempotency.prototype, 'save').mockRejectedValueOnce(new Error('Internal details'));
  await problem(post(f.cs, student, key), 500, 'INTERNAL_ERROR');
  expect(await db.offerings.findById(f.cs)).toMatchObject({ occupied: 0, version: 1 });
  expect(await db.audit.countDocuments({ entity: 'enrollments' })).toBe(audits);
  expect(await db.outbox.countDocuments({ kind: 'ENROLLMENT_CONFIRMED' })).toBe(events);
  expect(await db.enrollments.countDocuments({ offeringId: f.cs })).toBe(0);
  expect(await db.idempotency.countDocuments({ key })).toBe(0);
  await register(f.cs, student, key);
});

it('keeps attempts unique across sections and withdrawals, but allows a later-term repeat', async () => {
  const section = await db.offerings.findById(f.cs).lean().orFail();
  const other = String(
    (await db.offerings.create({ ...section, section: 'B', _id: new Types.ObjectId() }))._id,
  );
  const { id } = await register(f.cs);
  expect(await blocks(f.cs)).toEqual(['CAPACITY_REACHED', 'ALREADY_ENROLLED']);
  expect(await blocks(other)).toEqual(['DUPLICATE_COURSE']);
  await problem(post(f.cs), 409, 'DUPLICATE');
  await problem(post(other), 409, 'DUPLICATE');
  await db.enrollments.updateOne({ _id: id }, { status: 'WITHDRAWN', withdrawnAt: new Date() });
  await db.offerings.updateOne({ _id: f.cs }, { occupied: 0 });
  for (const target of [f.cs, other]) {
    expect(await blocks(target)).toEqual(['WITHDRAWN_TERM_ATTEMPT']);
    await problem(post(target), 409, 'DUPLICATE');
  }
  expect((await options()).currentCredits).toBe(0);
  const { data } = await history();
  expect(data.find((r) => r.id === id)).toMatchObject({
    status: 'WITHDRAWN',
    canRequestWithdrawal: false,
  });
  expect(data.some((r) => r.courseCode === 'CS201' && r.termStatus === 'CLOSED')).toBe(true);
  await problem(withdrawal(id), 409, 'CONFLICT');
});

it('uses the term-pinned inclusive cap, not a newer policy or past enrollments', async () => {
  const original = await db.policies.findById(demo.term.policyId).lean().orFail();
  const policy = await db.policies.create({
    ...original,
    _id: new Types.ObjectId(),
    revision: 2,
    creditCap: 5,
  });
  await db.terms.updateOne({ _id: f.termId }, { policyId: policy._id });
  await db.offerings.updateOne({ _id: f.draft }, { status: 'PUBLISHED', credits: 1 });
  await register(f.cs);
  expect(await blocks(f.lab)).toEqual([]);
  await register(f.lab);
  expect(await options()).toMatchObject({ currentCredits: 5, creditCap: 5 });
  expect(await blocks(f.draft)).toEqual(['CREDIT_CAP_EXCEEDED']);
  await problem(post(f.draft), 409, 'CONFLICT');
  expect(await db.offerings.findById(f.draft)).toMatchObject({ occupied: 0 });
});

it('serializes competing registrations for a student’s last six credits, accepting exactly 18', async () => {
  await db.offerings.updateOne({ _id: f.cs }, { credits: 12 });
  await db.offerings.updateMany(
    { _id: { $in: [f.lab, f.draft] } },
    { status: 'PUBLISHED', credits: 6 },
  );
  await register(f.cs);
  const responses = await Promise.all([post(f.lab), post(f.draft)]);
  const [accepted, rejected] = responses.sort((a, b) => a.status - b.status);
  await single(accepted, dto.confirmedEnrollment);
  await problem(rejected, 409, 'CONFLICT');
  expect(await options()).toMatchObject({ currentCredits: 18, creditCap: 18 });
  expect(await db.enrollments.countDocuments({ termId: f.termId })).toBe(2);
});

it('rechecks weekly, midterm and final overlap at confirmation and ignores unpublished revisions', async () => {
  await register(f.cs);
  expect(await blocks(f.lab)).toEqual([]);
  const lesson = await db.slots.findOne({ offeringId: f.lab }).lean().orFail();
  await db.slots.updateOne({ _id: lesson._id }, { startMin: 595 });
  expect(await blocks(f.lab)).toEqual(['SCHEDULE_CONFLICT']);
  await problem(post(f.lab), 409, 'SCHEDULE_CONFLICT');
  await db.slots.updateOne({ _id: lesson._id }, { startMin: 600 });
  for (const kind of ['MIDTERM', 'FINAL'] as const) {
    const exam = await db.slots.findOne({ offeringId: f.cs, kind }).lean().orFail();
    const slot = await db.slots.create({ ...exam, _id: new Types.ObjectId(), offeringId: f.lab });
    await problem(post(f.lab), 409, 'SCHEDULE_CONFLICT');
    await db.slots.updateOne({ _id: slot._id }, { status: 'SUPERSEDED' });
  }
  await db.slots.create({ ...lesson, _id: new Types.ObjectId(), status: 'DRAFT', startMin: 595 });
  await register(f.lab);
  const current = (await history()).data.filter((r) => r.termId === f.termId);
  expect(current.find((r) => r.offeringId === f.lab)?.schedule).toHaveLength(1);
  expect(current.find((r) => r.offeringId === f.cs)).toMatchObject({
    teacherName: 'Ali Raza',
    semesterNo: 2,
    section: 'A',
    status: 'ENROLLED',
    canRequestWithdrawal: true,
  });
});

it('scopes list totals and offering rosters by ownership, assignment or current department grant', async () => {
  const { opensAt, closesAt } = f.window;
  await db.windows.create({ termId: f.termId, programId: f.eeProgram, opensAt, closesAt });
  await register(f.ee, 'student11');
  const { id } = await register(f.lab);
  await register(f.lab, 'student02');
  const own = String(demo.owner);
  const query = (user: string, filter = '') => rows(records(user, filter), dto.enrollment);
  expect((await query(student)).data).toMatchObject([{ id, studentId: own, offeringId: f.lab }]);
  await problem(records('student02', `studentId=${own}`), 403, 'FORBIDDEN');
  expect((await query('admin')).meta.total).toBe(3);
  expect((await query('teacher.sara')).meta.total).toBe(1);
  for (const user of ['teacher.ali', registrar]) {
    expect((await query(user)).meta.total).toBe(2);
    expect((await query(user, `offeringId=${f.ee}`)).meta.total).toBe(0);
    expect((await query(user, `offeringId=${f.lab}&studentId=${own}`)).data).toMatchObject([
      { id },
    ]);
    await problem(members(f.ee, user), 403, 'FORBIDDEN');
  }
  for (const user of [student, 'teacher.sara', 'staff.finance'])
    await problem(members(f.lab, user), 403, 'FORBIDDEN');
  await problem(records('staff.finance'), 403, 'FORBIDDEN');
  for (const user of ['admin', 'teacher.ali', registrar]) {
    const first = await rows(members(f.lab, user, 'pageSize=1'), dto.rosterEntry);
    expect(first.meta.total).toBe(2);
    expect(first.data).toMatchObject([
      {
        enrollmentId: id,
        studentId: own,
        fullName: 'Zoya Karim',
        rollOrEmpId: 'STUDENT01',
        status: 'ENROLLED',
      },
    ]);
    const search = await rows(members(f.lab, user, 'q=ibrahim'), dto.rosterEntry);
    expect(search.data).toMatchObject([{ fullName: 'Ibrahim Aziz' }]);
  }
});

it('opens one numbered PUBLIC withdrawal case only, without changing the seat or copying private details', async () => {
  const { id } = await register(f.cs);
  const before = await db.counters.findOne({ namespace: 'case' }).orFail();
  const req = await request(`enrollments/${id}/withdrawal`, student, { body: reason });
  req.headers.delete('x-csrf-token');
  await problem(withdraw(req, context(id)), 403, 'FORBIDDEN');
  await problem(withdrawal(id, 'student02'), 404, 'NOT_FOUND');
  const [ok, duplicate] = (await Promise.all([withdrawal(id), withdrawal(id)])).sort(
    (a, b) => a.status - b.status,
  );
  const data = await single(ok, dto.withdrawalCase);
  await problem(duplicate, 409, 'DUPLICATE');
  expect(data).toMatchObject({
    enrollmentId: id,
    status: 'PENDING',
    type: 'WITHDRAWAL',
    caseNo: `CASE-${String(before.value + 1).padStart(6, '0')}`,
  });
  expect(await db.cases.findById(data.id)).toMatchObject({
    ...reason,
    caseNo: data.caseNo,
    departmentId: demo.cs.departmentId,
  });
  expect(await db.caseEvents.find({ caseId: data.id })).toMatchObject([
    { actorId: demo.owner, stage: 'PENDING', visibility: 'PUBLIC' },
  ]);
  const audit = await db.audit.findOne({ entityId: data.id, entity: 'cases' }).orFail();
  expect(JSON.stringify(audit)).not.toContain(reason.details);
  expect(await db.offerings.findById(f.cs)).toMatchObject({ occupied: 1, version: 2 });
  expect(await db.enrollments.findById(id)).toMatchObject({ status: 'ENROLLED' });
  for (const status of ['REVIEW', 'FORWARDED']) {
    await db.cases.updateOne({ _id: data.id }, { status });
    await problem(withdrawal(id), 409, 'DUPLICATE');
  }
  expect((await history()).data.find((e) => e.id === id)).toMatchObject({
    canRequestWithdrawal: false,
    pendingCaseNo: data.caseNo,
  });
  expect((await db.counters.findById(before._id).orFail()).value).toBe(before.value + 1);
});

it('blocks withdrawal after any result publication or term closure and rolls back a failed case audit', async () => {
  const { id } = await register(f.lab);
  const before = await db.counters.findOne({ namespace: 'case' }).orFail();
  const events = await db.caseEvents.countDocuments();
  vi.spyOn(repo, 'audit').mockImplementationOnce(() => {
    throw new Error('audit unavailable');
  });
  await problem(withdrawal(id), 500, 'INTERNAL_ERROR');
  expect(await db.cases.countDocuments({ enrollmentId: id })).toBe(0);
  expect(await db.caseEvents.countDocuments()).toBe(events);
  expect((await db.counters.findById(before._id).orFail()).value).toBe(before.value);
  const old = await db.results.findOne({ studentId: demo.owner }).lean().orFail();
  await db.results.create({
    ...old,
    _id: new Types.ObjectId(),
    termId: f.termId,
    offeringId: f.lab,
    enrollmentId: id,
    current: false,
  });
  await problem(withdrawal(id), 409, 'CONFLICT');
  expect((await history()).data.find((e) => e.id === id)?.canRequestWithdrawal).toBe(false);
  const second = await register(f.cs);
  await db.terms.updateOne({ _id: f.termId }, { status: 'CLOSED' });
  await problem(withdrawal(second.id), 409, 'TERM_LOCKED');
});
