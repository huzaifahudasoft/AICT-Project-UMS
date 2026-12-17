import { randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { PATCH as courseEdit } from '@/app/api/v1/courses/[id]/route';
import * as offerings from '@/app/api/v1/offerings/route';
import { PATCH as edit } from '@/app/api/v1/offerings/[id]/route';
import { POST as publish } from '@/app/api/v1/offerings/[id]/publish/route';
import * as terms from '@/app/api/v1/terms/route';
import { POST as activate } from '@/app/api/v1/terms/[id]/activate/route';
import { POST as advance } from '@/app/api/v1/terms/[id]/advance-semesters/route';
import { POST as close } from '@/app/api/v1/terms/[id]/close/route';
import * as windows from '@/app/api/v1/windows/route';
import { models as db } from '@/lib/db/modelRegistry';
import { campusToUtc, parseCampusDate, utcToCampus } from '@/lib/time';
import * as dto from '@/modules/terms/dto';
import { demoApi } from '../helpers/demoApi';

const request = demoApi('terms-test');
const routes = { terms, offerings, windows };
const actions = { activate, advance, close, edit, publish };
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const versionHeader = (version?: number) => (version === undefined ? {} : { version });
async function get(path: keyof typeof routes, query = '', user = 'admin') {
  return routes[path].GET(await request(path + query, user));
}
async function post(path: keyof typeof routes, body: object, user = 'admin', version?: number) {
  return routes[path].POST(await request(path, user, { body, ...versionHeader(version) }));
}
async function action(
  name: keyof typeof actions,
  id: string,
  body: object = {},
  version?: number,
  user = 'admin',
) {
  const prefix = name === 'publish' || name === 'edit' ? 'offerings' : 'terms';
  const suffix = {
    edit: '',
    publish: '/publish',
    advance: '/advance-semesters',
    activate: '/activate',
    close: '/close',
  }[name];
  if (name === 'close' && version === undefined)
    version = (await db.terms.findById(id).lean())?.version;
  const req = await request(`${prefix}/${id}${suffix}`, user, {
    method: name === 'edit' ? 'PATCH' : 'POST',
    body,
    ...versionHeader(version),
  });
  if (name === 'close') req.headers.set('Idempotency-Key', randomUUID());
  return actions[name](req, params(id));
}
async function result(response: Promise<Response>, status = 200) {
  const res = await response;
  expect(res.status).toBe(status);
  expect(res.headers.get('x-request-id')).toBe('terms-test');
  expect(res.headers.get('cache-control')).toBe('no-store');
  const json: unknown = await res.json();
  expect(json).toMatchObject(
    status >= 400 ? { error: { requestId: 'terms-test' } } : { meta: { requestId: 'terms-test' } },
  );
  expect(JSON.stringify(json)).not.toMatch(
    /passwordHash|MongoServerError|E11000|authVersion|@example|case details|ums_session/,
  );
  return json;
}
async function single<T>(response: Promise<Response>, schema: z.ZodType<T>, status = 200) {
  return z.object({ data: schema }).parse(await result(response, status)).data;
}
const day = (n: number) =>
  parseCampusDate(utcToCampus(new Date()).date).add({ days: n }).toString();
const at = (n: number) => campusToUtc(day(n), 540).toISOString();
const nowhere = new Types.ObjectId().toString();
async function load() {
  const term = await db.terms.findOne({ status: 'ACTIVE' }).lean().orFail();
  const admin = await db.users.findOne({ role: 'ADMIN' }).orFail();
  const cs = await db.offerings.findOne({ occupied: 9 }).lean().orFail();
  const ee = await db.offerings
    .findOne({ departmentId: { $ne: cs.departmentId } })
    .lean()
    .orFail();
  const course = await db.courses.findOne({ code: 'CS203' }).lean().orFail();
  return {
    term,
    cs,
    ee,
    course,
    admin: admin._id,
    termId: String(term._id),
    programId: String(cs.programId),
    other: String(ee.programId),
  };
}
let f: Awaited<ReturnType<typeof load>>;
beforeAll(async () => {
  f = await load();
});
const termInput = (code: string) => ({
  code,
  policyId: String(f.term.policyId),
  startDate: day(10),
  endDate: day(80),
});
const draft = (code: string) => single(post('terms', termInput(code)), dto.term, 201);
const section = (termId = f.termId) => ({
  termId,
  programId: f.programId,
  courseId: String(f.course._id),
  teacherId: String(f.cs.teacherId),
  section: ' c ',
  semesterNo: 2,
  capacity: 22,
});
const period = (termId = f.termId, programId = f.other) => ({
  termId,
  programId,
  opensAt: at(-2),
  closesAt: at(1),
});

it('F02: validates dates, timezone, policy and normalized codes, and keeps drafts out of non-Admin lists', async () => {
  const data = termInput(' winter-27 ');
  for (const fields of [
    { startDate: '2027-02-29' },
    { endDate: day(5) },
    { timezone: 'Fake/Campus' },
    { policyId: nowhere },
    { status: 'ACTIVE' },
    { extra: true },
  ]) {
    await result(post('terms', { ...data, ...fields }), 422);
  }
  const row = await draft(data.code);
  expect(row).toMatchObject({
    status: 'DRAFT',
    code: 'WINTER-27',
    version: 1,
    timezone: 'Asia/Karachi',
  });
  expect(await result(post('terms', { ...data, code: row.code }), 409)).toMatchObject({
    error: { code: 'DUPLICATE' },
  });
  expect(await result(get('terms', '?status=DRAFT&q=Winter-27'))).toMatchObject({
    data: [row],
    meta: { total: 1 },
  });
  expect(await result(get('terms', '?status=DRAFT', 'student01'))).toMatchObject({ data: [] });
  const duplicate = await result(action('activate', row.id), 409);
  expect(duplicate).toMatchObject({ error: { code: 'CONFLICT' } });
  expect(JSON.stringify(duplicate)).toContain(f.term.code);
  await result(action('close', row.id), 409);
  await result(post('windows', period(row.id)), 409);
  expect(await db.audit.countDocuments({ entityId: row.id })).toBe(1);
  expect(await db.locks.findOne({ key: `term:${row.id}` })).toMatchObject({ serial: 1 });
});

it('serializes competing activations, pins the exact revision and zone and accepts pre-term registration', async () => {
  const zone = await db.settings.create({
    key: 'timezone',
    value: 'Asia/Tokyo',
    changedBy: f.admin,
  });
  const a = await draft('SPRING-X');
  const b = await draft('SPRING-Y');
  expect([a.timezone, b.timezone]).toEqual(['Asia/Tokyo', 'Asia/Tokyo']);
  await db.settings.updateOne({ _id: zone._id }, { $set: { value: 'Asia/Karachi' } });
  await db.terms.updateOne({ _id: f.term._id }, { $set: { status: 'CLOSED' } });
  try {
    const race = await Promise.all([action('activate', a.id), action('activate', b.id)]);
    expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
    const active = await db.terms.findOne({ status: 'ACTIVE' }).lean().orFail();
    const id = String(active._id);
    expect(await db.terms.countDocuments({ status: 'ACTIVE' })).toBe(1);
    expect(active).toMatchObject({ timezone: 'Asia/Tokyo', policyId: f.term.policyId, version: 2 });
    expect(await db.audit.findOne({ entityId: id, action: 'terms.activate' })).toMatchObject({
      sanitizedDiff: { revision: 1, timezone: 'Asia/Tokyo' },
    });
    expect(await db.locks.exists({ key: 'term:global' })).toBeTruthy();
    const input = period(id);
    const first = await single(post('windows', input), dto.enrollmentWindow, 201);
    expect(first).toMatchObject({ timezone: 'Asia/Tokyo', status: 'OPEN', version: 1 });
    const midnight = campusToUtc(day(81), 0, 'Asia/Tokyo');
    await result(post('windows', { ...input, closesAt: midnight.toISOString() }), 422);
    const last = {
      ...input,
      opensAt: at(3),
      closesAt: new Date(midnight.getTime() - 1).toISOString(),
    };
    expect(await single(post('windows', last, 'admin', 1), dto.enrollmentWindow)).toMatchObject({
      id: first.id,
      status: 'UPCOMING',
      version: 2,
    });
    await result(post('windows', input, 'admin', 1), 412);
    expect(await db.windows.countDocuments({ termId: id })).toBe(1);
    await result(action('close', id));
    expect(await result(get('windows', `?termId=${id}`, 'student11'))).toMatchObject({
      data: [{ status: 'CLOSED' }],
    });
  } finally {
    await db.terms.updateMany({ _id: { $in: [a.id, b.id] } }, { $set: { status: 'CLOSED' } });
    await db.terms.updateOne({ _id: f.term._id }, { $set: { status: 'ACTIVE' } });
  }
});

it('blocks closure on missing current results or any open withdrawal; freezes academics after resolution', async () => {
  const registration = await db.enrollments.findOne({ offeringId: f.ee._id }).orFail();
  const release = await db.results.create({
    enrollmentId: registration._id,
    studentId: registration.studentId,
    offeringId: f.ee._id,
    termId: f.term._id,
    publicationNo: 1,
    items: [
      { key: 'final', name: 'Final', group: 'FINAL', weight: '100', maximum: '100', score: '80' },
    ],
    total: '80',
    letter: 'A-',
    points: '3.70',
    credits: 3,
    policyId: f.term.policyId,
    publishedAt: mongoose.now(),
    current: false,
  });
  const attempt = () => action('close', f.termId);
  const counts = (missingResults: number, pendingWithdrawals: number) => ({
    error: { code: 'CONFLICT', dependentCounts: { missingResults, pendingWithdrawals } },
  });
  expect(await result(attempt(), 409)).toMatchObject(counts(1, 0));
  const withdrawal = await db.cases.create({
    caseNo: 'WITH-08',
    type: 'WITHDRAWAL',
    status: 'PENDING',
    studentId: registration.studentId,
    departmentId: f.ee.departmentId,
    enrollmentId: registration._id,
    subject: 'Request',
    details: 'case details',
  });
  const both = await result(attempt(), 409);
  expect(both).toMatchObject(counts(1, 1));
  expect(JSON.stringify(both)).not.toMatch(/EE201|WITH-08|case details/);
  await db.results.updateOne({ _id: release._id }, { $set: { current: true } });
  for (const status of ['PENDING', 'REVIEW', 'FORWARDED'] as const) {
    await db.cases.updateOne({ _id: withdrawal._id }, { $set: { status } });
    expect(await result(attempt(), 409)).toMatchObject(counts(0, 1));
  }
  expect(await db.audit.countDocuments({ action: 'terms.close', entityId: f.term._id })).toBe(0);
  await db.cases.updateOne({ _id: withdrawal._id }, { $set: { status: 'REJECTED' } });
  const plan = await db.plans.create({
    offeringId: f.ee._id,
    status: 'PUBLISHED',
    publicationNo: 1,
    items: [{ key: 'final', name: 'Final', group: 'FINAL', weight: '100', maximum: '100' }],
  });
  try {
    expect(await single(attempt(), dto.term)).toMatchObject({ status: 'CLOSED', version: 2 });
    for (const response of [
      () => post('offerings', section()),
      () => post('windows', period()),
      () => action('edit', String(f.cs._id), { capacity: 12 }, 1),
      () => action('advance', f.termId, { programId: f.programId, fromSemesterNo: 2 }),
    ]) {
      expect(await result(response(), 409)).toMatchObject({ error: { code: 'TERM_LOCKED' } });
    }
    expect(await db.audit.countDocuments({ action: 'terms.close', entityId: f.term._id })).toBe(1);
    expect(await result(get('terms', '?q=SPRING-2026', 'student11'))).toMatchObject({
      data: [{ status: 'CLOSED' }],
    });
    expect(
      await db.cases.countDocuments({ type: 'INFO_CORRECTION', status: 'PENDING' }),
    ).toBeGreaterThan(0);
  } finally {
    await db.plans.deleteOne({ _id: plan._id });
    await db.terms.updateOne(
      { _id: f.term._id },
      { $set: { status: 'ACTIVE', version: f.term.version } },
    );
  }
});

it('F02: rejects cross-department, out-of-range, unauthorized or derived draft fields', async () => {
  const data = section();
  for (const fields of [
    { programId: f.other },
    { semesterNo: 0 },
    { semesterNo: 9 },
    { semesterNo: 2.2 },
    { teacherId: String(f.admin) },
    { teacherId: nowhere },
    { capacity: 0 },
    { capacity: 1.2 },
    { section: '  ' },
    { credits: 4 },
    { occupied: 3 },
    { status: 'PUBLISHED' },
  ]) {
    await result(post('offerings', { ...data, ...fields }), 422);
  }
  await result(post('offerings', section(nowhere)), 404);
  await result(action('edit', nowhere, { capacity: 1 }, 1), 404);
  await result(action('publish', 'invalid'), 422);
  for (const query of [
    '?semesterNo=0',
    '?status=ACTIVE',
    '?teacherId=bad',
    '?departmentId=ignored',
    '?sort=teacherId',
  ])
    await result(get('offerings', query), 422);
});

it('edits a draft and requires an active teacher and a live class slot before freezing course credits', async () => {
  const term = await draft('OFFER-08');
  const data = section(term.id);
  const row = await single(post('offerings', data), dto.offering, 201);
  expect(row).toMatchObject({
    section: 'C',
    status: 'DRAFT',
    credits: 3,
    departmentId: String(f.cs.departmentId),
    occupied: 0,
    version: 1,
  });
  await result(post('offerings', { ...data, section: 'C' }), 409);
  const fields = { teacherId: String(f.ee.teacherId), section: 'D', capacity: 24 };
  await result(action('edit', row.id, fields), 428);
  expect(await single(action('edit', row.id, fields, 1), dto.offering)).toMatchObject({
    ...fields,
    version: 2,
  });
  expect(await result(action('edit', row.id, fields, 1), 412)).toMatchObject({
    error: { code: 'STALE_VERSION' },
  });
  const release = () => action('publish', row.id);
  const noClass = await result(release(), 409);
  expect(noClass).toMatchObject({ error: { code: 'CONFLICT' } });
  expect(JSON.stringify(noClass)).toContain('class slot');
  const room = await db.rooms.findOne({ code: 'C-12' }).orFail();
  const slot = await db.slots.create({
    termId: term.id,
    offeringId: row.id,
    roomId: room._id,
    kind: 'CLASS',
    weekday: 1,
    startMin: 540,
    endMin: 600,
    effectiveFrom: term.startDate,
    effectiveTo: term.endDate,
    authorId: f.admin,
    status: 'CANCELLED',
  });
  await result(release(), 409);
  await db.slots.updateOne({ _id: slot._id }, { $set: { status: 'PUBLISHED' } });
  await db.users.updateOne({ _id: f.ee.teacherId }, { $set: { status: 'SUSPENDED' } });
  try {
    await result(release(), 422);
  } finally {
    await db.users.updateOne({ _id: f.ee.teacherId }, { $set: { status: 'ACTIVE' } });
  }
  const credits = (creditHours: number, version: number) =>
    request(`courses/${row.courseId}`, 'admin', {
      method: 'PATCH',
      version,
      body: { creditHours },
    }).then((req) => courseEdit(req, params(row.courseId)));
  await result(credits(4, 1));
  expect(await single(release(), dto.offering)).toMatchObject({
    status: 'PUBLISHED',
    version: 3,
    credits: 4,
  });
  await result(credits(5, 2));
  await result(release(), 409);
  expect(await db.offerings.findById(row.id)).toMatchObject({ credits: 4, version: 3 });
  expect(await db.locks.findOne({ key: `term:${term.id}` })).toMatchObject({ serial: 4 });
  expect(await db.audit.countDocuments({ entityId: row.id })).toBe(3);
});

it('only allows versioned capacity changes above or at the published roster, including concurrent edits', async () => {
  const id = String(f.cs._id);
  const update = (body: object) => action('edit', id, body, 1);
  await result(update({ credits: 7 }), 422);
  await result(update({ section: 'B' }), 409);
  await result(update({ teacherId: String(f.ee.teacherId) }), 409);
  await result(update({ capacity: 8 }), 409);
  await result(update({ capacity: 51 }), 409);
  const race = await Promise.all([update({ capacity: 9 }), update({ capacity: 12 })]);
  expect(race.map((r) => r.status).sort()).toEqual([200, 412]);
  expect(await db.offerings.findById(id)).toMatchObject({
    status: 'PUBLISHED',
    occupied: 9,
    version: 2,
  });
});

it('rejects reversed or late windows and advances only the requested active cohort outside registration', async () => {
  const input = period();
  for (const fields of [
    { opensAt: input.closesAt },
    { opensAt: at(3) },
    { closesAt: at(90) },
    { opensAt: '2026-02-29' },
    { status: 'OPEN' },
  ])
    await result(post('windows', { ...input, ...fields }), 422);
  const status = async () => result(get('windows', `?termId=${f.termId}`, 'student11'));
  await result(post('windows', input));
  expect(await status()).toMatchObject({
    data: [{ programId: f.other, status: 'OPEN' }],
    meta: { total: 1 },
  });
  const run = (id: string, fromSemesterNo = 2) =>
    action('advance', id, { programId: f.other, fromSemesterNo });
  await result(run(f.termId), 409);
  await result(run((await draft('COHORT-08')).id), 409);
  await result(post('windows', { ...input, closesAt: at(-1) }));
  expect(await status()).toMatchObject({ data: [{ status: 'CLOSED' }] });
  const outsider = await db.users.findOne({ rollOrEmpId: 'STUDENT12' }).orFail();
  await db.users.updateOne({ _id: outsider._id }, { $set: { status: 'SUSPENDED' } });
  try {
    expect(await single(run(f.termId), dto.advanced)).toMatchObject({
      advanced: 1,
      fromSemesterNo: 2,
    });
    expect(await db.users.findOne({ rollOrEmpId: 'STUDENT11' })).toMatchObject({
      semesterNo: 3,
      version: 2,
    });
    expect(await db.users.findById(outsider._id)).toMatchObject({ semesterNo: 2 });
    expect(await db.users.findOne({ rollOrEmpId: 'STUDENT01' })).toMatchObject({ semesterNo: 2 });
    expect(await db.audit.findOne({ action: 'terms.advance-semesters' })).toMatchObject({
      sanitizedDiff: { advanced: 1 },
    });
    expect(await single(run(f.termId, 8), dto.advanced)).toMatchObject({ advanced: 0 });
    await result(run(f.termId, 9), 422);
  } finally {
    await db.users.updateOne({ _id: outsider._id }, { $set: { status: 'ACTIVE' } });
  }
});

it('applies filter and role predicates before paging and rejects attempts to widen scope', async () => {
  const q = `?termId=${f.termId}`;
  const list = async (user: string, extra = '') => result(get('offerings', q + extra, user));
  expect(
    await list(
      'admin',
      `&teacherId=${String(f.cs.teacherId)}&programId=${f.programId}&semesterNo=2&status=PUBLISHED&pageSize=1&sort=-capacity`,
    ),
  ).toMatchObject({ data: [{ capacity: 30 }], meta: { total: 2, pageSize: 1 } });
  expect(await list('admin', '&q=structures')).toMatchObject({ data: [{ id: String(f.cs._id) }] });
  expect(await list('teacher.ali')).toMatchObject({ meta: { total: 3 } });
  expect(await list('teacher.ali', `&teacherId=${String(f.ee.teacherId)}`)).toMatchObject({
    data: [],
  });
  expect(await list('student01')).toMatchObject({
    data: [{ status: 'PUBLISHED' }, { status: 'PUBLISHED' }],
  });
  expect(await list('student01', '&status=DRAFT')).toMatchObject({ data: [] });
  expect(await list('staff.registrar', `&programId=${f.other}`)).toMatchObject({ data: [] });
  expect(await list('staff.registrar')).toMatchObject({ meta: { total: 3 } });
  await result(get('windows', `?programId=${f.other}`, 'student01'), 403);
  await result(get('windows', '', 'teacher.ali'), 403);
  await result(get('windows', '', 'staff.registrar'), 403);
  await result(get('terms', '', ''), 401);
  const noCsrf = await request('terms', 'admin', { body: termInput('NO-CSRF') });
  noCsrf.headers.delete('x-csrf-token');
  await result(terms.POST(noCsrf), 403);
});

it.each(['teacher.ali', 'student01', 'staff.registrar'])(
  'denies %s every academic mutation before parsing input',
  async (user) => {
    for (const name of ['terms', 'offerings', 'windows'] as const)
      await result(post(name, {}, user), 403);
    for (const name of ['activate', 'close', 'advance', 'edit', 'publish'] as const)
      expect(await result(action(name, f.termId, {}, 1, user), 403)).toMatchObject({
        error: { code: 'FORBIDDEN' },
      });
  },
);
