import mongoose, { Types } from 'mongoose';
import { beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GET } from '@/app/api/v1/calendar/route';
import { POST } from '@/app/api/v1/calendar/slots/route';
import { PATCH as edit } from '@/app/api/v1/calendar/slots/[id]/route';
import { POST as publish } from '@/app/api/v1/calendar/slots/[id]/publish/route';
import { POST as replace } from '@/app/api/v1/calendar/slots/[id]/replace/route';
import { POST as cancel } from '@/app/api/v1/calendar/slots/[id]/cancel/route';
import { models as db } from '@/lib/db/modelRegistry';
import { campusToUtc, isoWeekday, parseCampusDate, utcToCampus } from '@/lib/time';
import { calendarEntry, slot, timetableEntry } from '@/modules/calendar/dto';
import * as repo from '@/modules/calendar/repo';
import { demoApi } from '../helpers/demoApi';

const requestId = 'calendar-test';
const request = demoApi(requestId);
const path = 'calendar/slots';
const staff = 'staff.registrar';
const actions = { edit, publish, replace, cancel };
const today = parseCampusDate(utcToCampus(new Date()).date);
const day = (days: number) => today.add({ days }).toString();
const id = () => new Types.ObjectId().toString();

async function create(body: object, user = 'admin') {
  return POST(await request(path, user, { body }));
}
async function action(
  name: keyof typeof actions,
  key: string,
  body: object = {},
  version?: number,
  user = 'admin',
) {
  const suffix = name === 'edit' ? '' : `/${name}`;
  const req = await request(`${path}/${key}${suffix}`, user, {
    method: name === 'edit' ? 'PATCH' : 'POST',
    body,
    ...(version !== undefined && { version }),
  });
  return actions[name](req, { params: Promise.resolve({ id: key }) });
}
async function get(query: string, user = 'admin') {
  return GET(await request(`calendar?${query}`, user));
}
async function result(response: Promise<Response> | Response, status = 200) {
  const res = await response;
  const body: unknown = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(status);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(res.headers.get('x-request-id')).toBe(requestId);
  expect(body).toMatchObject(status < 400 ? { meta: { requestId } } : { error: { requestId } });
  expect(JSON.stringify(body)).not.toMatch(
    /studentId|student0|Zoya|Karim|rollOrEmpId|recipientIds|@example|authorId|MongoServerError/i,
  );
  return body;
}
async function one(response: Promise<Response>, status = 200) {
  return z.object({ data: slot }).parse(await result(response, status)).data;
}
async function list(query: string, user = 'admin') {
  return z
    .object({ data: calendarEntry.array(), meta: z.object({ total: z.number() }) })
    .parse(await result(get(query, user)));
}
async function problem(response: Promise<Response>, status: number, code: string) {
  expect(await result(response, status)).toMatchObject({ error: { code } });
}
async function collision(
  response: Promise<Response>,
  conflictType: string,
  date = day(2),
  timeRange = '09:00–10:00',
) {
  expect(await result(response, 409)).toEqual({
    error: {
      code: 'SCHEDULE_CONFLICT',
      requestId,
      message: 'The proposed time conflicts with the schedule.',
      fields: { conflictType, date, timeRange },
    },
  });
}
const draft = (body: object, user?: string) => one(create(body, user), 201);
const release = async (body: object) => one(action('publish', (await draft(body)).id));

async function load() {
  const cs = await db.offerings.findOne({ occupied: 9 }).lean().orFail();
  const lab = await db.offerings
    .findOne({ departmentId: cs.departmentId, occupied: 1 })
    .lean()
    .orFail();
  const ee = await db.offerings
    .findOne({ departmentId: { $ne: cs.departmentId } })
    .lean()
    .orFail();
  const { policyId, timezone } = await db.terms.findById(cs.termId).lean().orFail();
  const room = async (code: string) => String((await db.rooms.findOne({ code }).orFail())._id);
  const user = async (login: string) =>
    (await db.users.findOne({ email: `${login}@example.test` }).orFail())._id;
  return {
    cs,
    lab,
    ee,
    policyId,
    timezone,
    c12: await room('C-12'),
    other: await room('LAB-01'),
    student: await user('student01'),
    second: await user('student02'),
    registrar: await user(staff),
  };
}
let f: Awaited<ReturnType<typeof load>>;
beforeAll(async () => {
  f = await load();
});

async function fixture() {
  const term = await db.terms.create({
    code: id(),
    policyId: f.policyId,
    timezone: f.timezone,
    startDate: day(-12),
    endDate: day(30),
    status: 'DRAFT',
  });
  const section = (base: typeof f.cs) => ({ ...base, _id: id(), termId: term._id, occupied: 0 });
  const a = section(f.cs);
  const b = section(f.lab);
  const c = section(f.ee);
  const d = { ...section(f.lab), section: 'B', teacherId: f.ee.teacherId };
  await db.offerings.insertMany([a, b, c, d]);
  return { termId: String(term._id), a: a._id, b: b._id, c: c._id, d: d._id };
}
async function enroll(offeringId: string, studentId = f.student, withdrawn = false) {
  const { termId, courseId } = await db.offerings.findById(offeringId).orFail();
  if (!withdrawn) await db.offerings.updateOne({ _id: offeringId }, { $inc: { occupied: 1 } });
  const enrolledAt = mongoose.now();
  enrolledAt.setTime(campusToUtc(day(-12), 0).getTime());
  return db.enrollments.create({
    studentId,
    termId,
    courseId,
    offeringId,
    enrolledAt,
    status: withdrawn ? 'WITHDRAWN' : 'ENROLLED',
    ...(withdrawn && { withdrawnAt: mongoose.now() }),
  });
}
const weekly = (offeringId: string, startMin = 540, roomId = f.c12) => ({
  offeringId,
  roomId,
  kind: 'CLASS',
  weekday: isoWeekday(day(2)),
  startMin,
  endMin: startMin + 60,
  effectiveFrom: day(2),
  effectiveTo: day(30),
});
const exam = (offeringId: string, date = day(23)) => ({
  offeringId,
  roomId: f.other,
  kind: 'MIDTERM',
  date,
  startMin: 540,
  endMin: 600,
});

it('validates the strict discriminator, term boundaries, minutes, path, query and CSRF before saving', async () => {
  const { a, termId } = await fixture();
  const input = weekly(a);
  for (const fields of [
    { date: day(2) },
    { weekday: undefined },
    { weekday: 0 },
    { weekday: 8 },
    { weekday: 1.5 },
    { effectiveFrom: undefined },
    { effectiveTo: undefined },
    { effectiveFrom: day(-13) },
    { effectiveTo: day(31) },
    { effectiveTo: day(1) },
    { effectiveTo: '2026-02-29' },
    { effectiveFrom: day(3), effectiveTo: day(4) },
    { startMin: -1 },
    { startMin: 59.5 },
    { startMin: 600 },
    { startMin: 1439, endMin: 1 },
    { endMin: 1440 },
    { termId },
    { teacherId: String(f.cs.teacherId) },
    { authorId: id() },
    { replacesId: id() },
    { status: 'PUBLISHED' },
    { kind: 'LECTURE' },
    { roomId: 'bad' },
    { extra: true },
  ])
    await problem(create({ ...input, ...fields }), 422, 'VALIDATION_FAILED');
  for (const fields of [
    { weekday: 2 },
    { date: undefined },
    { date: day(-13) },
    { date: day(31) },
    { effectiveTo: day(25) },
  ])
    await problem(create({ ...exam(a), ...fields }), 422, 'VALIDATION_FAILED');
  for (const query of [
    'from=2026-02-29',
    `from=${day(4)}&to=${day(3)}`,
    'status=ACTIVE',
    'sort=teacherId',
    'pageSize=101',
    'departmentId=x',
  ])
    await problem(get(query), 422, 'VALIDATION_FAILED');
  await problem(action('publish', 'bad'), 422, 'VALIDATION_FAILED');
  await problem(action('edit', 'bad', { roomId: f.other }), 422, 'VALIDATION_FAILED');
  await problem(create(weekly(id())), 404, 'NOT_FOUND');
  await problem(create(input, ''), 401, 'UNAUTHENTICATED');
  const req = await request(path, 'admin', { body: input });
  req.headers.delete('x-csrf-token');
  await problem(POST(req), 403, 'FORBIDDEN');
  expect(await db.slots.countDocuments({ termId })).toBe(0);
  const row = await draft({ ...input, startMin: 0, endMin: 1439 });
  expect(row).toMatchObject({
    termId,
    teacherId: String(f.cs.teacherId),
    status: 'DRAFT',
    version: 1,
  });
  await problem(action('edit', row.id, { date: day(4) }), 422, 'VALIDATION_FAILED');
  await problem(action('edit', row.id, { termId }), 422, 'VALIDATION_FAILED');
  const updated = await one(action('edit', row.id, exam(a, day(-12)), 1));
  expect(updated).toMatchObject({
    kind: 'MIDTERM',
    date: day(-12),
    effectiveFrom: day(-12),
    effectiveTo: day(-12),
    version: 2,
  });
  expect(updated).not.toHaveProperty('weekday');
  await problem(action('edit', row.id, { startMin: 541 }, 1), 412, 'STALE_VERSION');
  await problem(action('edit', row.id, { endMin: 530 }), 422, 'VALIDATION_FAILED');
  expect(await one(action('edit', row.id, input, 2))).toMatchObject({ ...input, version: 3 });
  expect(await db.slots.findById(row.id).lean()).not.toHaveProperty('date');
});

it('T05: C-12 allows 09:00–10:00 and 10:00–11:00; previews, edits and publication reject 09:55', async () => {
  const { a, b, c } = await fixture();
  const pending = await draft(weekly(c, 595));
  const first = await release(weekly(a));
  const second = await release(weekly(b, 600));
  expect([first.status, second.status]).toEqual(['PUBLISHED', 'PUBLISHED']);
  for (const attempt of [
    () => create(weekly(c, 595)),
    () => action('publish', pending.id),
    () => action('edit', pending.id, { startMin: 595 }, 1),
  ])
    await collision(attempt(), 'ROOM_CONFLICT', day(2), '09:55–10:55');
  expect(await db.slots.findById(pending.id)).toMatchObject({ status: 'DRAFT', version: 1 });
  expect(await db.outbox.countDocuments({ resourceId: pending.id })).toBe(0);
  expect(await one(action('edit', pending.id, { startMin: 660, endMin: 720 }, 1))).toMatchObject({
    status: 'DRAFT',
    version: 2,
  });
  await problem(action('edit', first.id, { startMin: 530 }), 409, 'CONFLICT');
});

it('T05: catches a shared teacher or section in another room on the last matching date only', async () => {
  const { a, b, c } = await fixture();
  await release({ ...weekly(a), effectiveFrom: day(30) });
  await collision(create(weekly(b, 540, f.other)), 'TEACHER_CONFLICT', day(30));
  await collision(create(weekly(a, 540, f.other)), 'SECTION_CONFLICT', day(30));
  await release({ ...weekly(b), effectiveTo: day(29) });
  await release({ ...weekly(c), weekday: isoWeekday(day(3)) });
  await release(weekly((await fixture()).a));
});

it('rechecks live enrollment for class and exam collisions across rooms and teachers without roster disclosure', async () => {
  const { a, d } = await fixture();
  const section = await draft(weekly(d, 540, f.other));
  const midterm = await draft(exam(d));
  await release(weekly(a));
  await enroll(a);
  const student = await enroll(d);
  await collision(action('publish', section.id), 'STUDENT_CONFLICT');
  await collision(action('publish', midterm.id), 'STUDENT_CONFLICT', day(23));
  await collision(create({ ...exam(d), kind: 'FINAL' }, staff), 'STUDENT_CONFLICT', day(23));
  await db.enrollments.updateOne(
    { _id: student._id },
    { $set: { status: 'WITHDRAWN', withdrawnAt: mongoose.now() } },
  );
  await one(action('publish', midterm.id));
  expect(
    (await db.outbox.findOne({ resourceId: midterm.id }).orFail()).recipientIds.map(String),
  ).toEqual([String(f.ee.teacherId)]);
});

it('checks active room capacity at both preview and release; blocks a second exam of the same kind even on a different date', async () => {
  const { a } = await fixture();
  const room = await db.rooms.create({
    code: 'TINY',
    building: 'West',
    capacity: 9,
    status: 'ACTIVE',
  });
  const input = weekly(a, 540, String(room._id));
  await collision(create(input), 'ROOM_CAPACITY');
  await db.rooms.updateOne({ _id: room._id }, { $set: { capacity: 10 } });
  const row = await draft(input);
  await db.rooms.updateOne({ _id: room._id }, { $set: { status: 'ARCHIVED' } });
  await collision(action('publish', row.id), 'ROOM_CAPACITY');
  const duplicate = await draft(exam(a, day(24)));
  const original = await release(exam(a));
  await collision(action('publish', duplicate.id), 'DUPLICATE_EXAM', day(24));
  await collision(create(exam(a, day(12))), 'DUPLICATE_EXAM', day(12));
  await release({ ...exam(a, day(21)), kind: 'FINAL' });
  const revised = await one(action('replace', original.id, { date: day(26) }, original.version));
  expect(revised).toMatchObject({
    replacesId: original.id,
    effectiveFrom: day(26),
    effectiveTo: day(26),
  });
});

it('T05: requires If-Match, retains the prior publication on failure and atomically swaps an overlapping revision with a single outbox event', async () => {
  const { a, b, termId } = await fixture();
  await enroll(a);
  await enroll(a, f.second, true);
  const original = await release(weekly(a));
  await release(weekly(b, 600));
  const move = { startMin: 530, endMin: 590 };
  const revise = (version?: number) => action('replace', original.id, move, version);
  await problem(revise(), 428, 'PRECONDITION_REQUIRED');
  expect(await result(revise(1), 412)).toMatchObject({
    error: { code: 'STALE_VERSION', fields: { version: '2' } },
  });
  await collision(
    action('replace', original.id, weekly(a, 595), 2),
    'ROOM_CONFLICT',
    day(2),
    '09:55–10:55',
  );
  await problem(action('replace', original.id, { offeringId: b }, 2), 422, 'VALIDATION_FAILED');
  const query = `termId=${termId}&offeringId=${a}`;
  expect((await list(query)).data).toMatchObject([original]);
  const revised = await one(revise(2));
  expect(revised).toMatchObject({
    ...move,
    offeringId: a,
    replacesId: original.id,
    status: 'PUBLISHED',
    version: 1,
  });
  await problem(revise(2), 412, 'STALE_VERSION');
  await problem(action('publish', revised.id), 409, 'CONFLICT');
  expect((await list(`${query}&status=SUPERSEDED`)).data).toMatchObject([
    { ...original, status: 'SUPERSEDED', version: 3 },
  ]);
  expect((await list(query, 'student01')).data).toMatchObject([revised]);
  expect((await list(query, staff)).data).toMatchObject([revised]);
  const events = await db.outbox.find({ resourceId: { $in: [original.id, revised.id] } }).lean();
  expect(events).toHaveLength(2);
  expect(new Set(events.map((e) => e.eventKey)).size).toBe(2);
  for (const event of events) {
    expect(event).toMatchObject({ kind: 'SCHEDULE_RELEASE', state: 'PENDING', attempts: 0 });
    expect(event.recipientIds.map(String).sort()).toEqual(
      [String(f.student), String(f.cs.teacherId)].sort(),
    );
  }
  expect(await db.audit.findOne({ entityId: revised.id, action: 'slots.replace' })).toMatchObject({
    requestId,
    sanitizedDiff: { replacesId: original.id },
  });
});

it('rolls back both versions and the audit when the outbox write fails', async () => {
  const { a } = await fixture();
  const row = await release(weekly(a));
  vi.spyOn(repo, 'enqueue').mockImplementationOnce(() => {
    throw new Error('outbox failure');
  });
  await problem(action('replace', row.id, { roomId: f.other }, row.version), 500, 'INTERNAL_ERROR');
  expect(await db.slots.findById(row.id)).toMatchObject({
    status: 'PUBLISHED',
    version: row.version,
  });
  expect(await db.slots.exists({ replacesId: row.id })).toBeNull();
  expect(await db.audit.exists({ 'sanitizedDiff.replacesId': row.id })).toBeNull();
});

it('keeps historical meetings and saved attendance on the original slot and only revises future teaching', async () => {
  const { a } = await fixture();
  const enrollment = await enroll(a);
  const row = await release({ ...weekly(a), effectiveFrom: day(-12) });
  const meeting = await db.meetings.create({
    offeringId: a,
    slotId: row.id,
    date: day(-5),
    teacherId: f.cs.teacherId,
    submittedAt: mongoose.now(),
  });
  const mark = await db.attendance.create({
    meetingId: meeting._id,
    enrollmentId: enrollment._id,
    status: 'PRESENT',
  });
  await problem(action('replace', row.id, { startMin: 550 }, row.version), 409, 'CONFLICT');
  const next = await one(action('replace', row.id, weekly(a, 600), row.version));
  expect(next.replacesId).toBe(row.id);
  expect(await db.slots.findById(row.id)).toMatchObject({
    status: 'SUPERSEDED',
    startMin: 540,
    effectiveFrom: day(-12),
  });
  expect((await db.meetings.findById(meeting._id).orFail()).slotId.toString()).toBe(row.id);
  expect(await db.attendance.findById(mark._id)).toMatchObject({
    meetingId: meeting._id,
    status: 'PRESENT',
  });
});

it('protects the last future class despite past classes, exams and drafts; notifies on successful cancellation', async () => {
  const { a } = await fixture();
  await enroll(a);
  const row = await release(weekly(a));
  await release({ ...weekly(a), effectiveFrom: day(-12), effectiveTo: day(-1) });
  await release(exam(a, day(4)));
  const spare = await draft(weekly(a, 600));
  const remove = () => action('cancel', row.id, {}, row.version);
  await problem(remove(), 409, 'CONFLICT');
  await problem(
    action('replace', row.id, { ...exam(a, day(12)), kind: 'FINAL' }, row.version),
    409,
    'CONFLICT',
  );
  expect(await db.outbox.countDocuments({ resourceId: row.id })).toBe(1);
  await one(action('publish', spare.id));
  expect(await one(remove())).toMatchObject({ id: row.id, version: 3, status: 'CANCELLED' });
  await problem(action('cancel', spare.id), 409, 'CONFLICT');
  const events = await db.outbox.find({ resourceId: row.id }).lean();
  expect(events).toHaveLength(2);
  expect(events.every((event) => event.recipientIds.length === 2)).toBe(true);
  expect(await db.audit.countDocuments({ entityId: row.id, action: 'slots.cancel' })).toBe(1);
});

it('limits drafting and calendar reads to the live Staff department; reserves every release action for Admin', async () => {
  const { a, b, c, termId } = await fixture();
  const query = `termId=${termId}`;
  const row = await draft(weekly(a), staff);
  expect(await one(action('edit', row.id, { roomId: f.other }, 1, staff))).toMatchObject({
    status: 'DRAFT',
    version: 2,
  });
  const foreign = await draft(weekly(c));
  await problem(create(weekly(c), staff), 403, 'FORBIDDEN');
  await problem(action('edit', row.id, { offeringId: c }, 2, staff), 403, 'FORBIDDEN');
  await problem(action('edit', foreign.id, { roomId: f.other }, 1, staff), 403, 'FORBIDDEN');
  for (const user of ['staff.finance', 'teacher.ali', 'student01'])
    await problem(create(weekly(b), user), 403, 'FORBIDDEN');
  await problem(get(query, 'staff.finance'), 403, 'FORBIDDEN');
  await problem(action('publish', row.id, {}, 2, staff), 403, 'FORBIDDEN');
  expect((await list(query, staff)).data.map((s) => s.id)).toEqual([row.id]);
  expect((await list(query, 'teacher.ali')).data).toEqual([]);
  const live = await one(action('publish', row.id));
  await problem(action('cancel', row.id, {}, live.version, staff), 403, 'FORBIDDEN');
  await problem(action('replace', row.id, weekly(a), live.version, staff), 403, 'FORBIDDEN');
  const grants = await db.staffGrants.findOne({ staffId: f.registrar }).lean().orFail();
  await db.staffGrants.updateOne({ _id: grants._id }, { $pull: { grants: 'calendar.draft' } });
  try {
    await problem(get(query, staff), 403, 'FORBIDDEN');
    await problem(create(weekly(b), staff), 403, 'FORBIDDEN');
  } finally {
    await db.staffGrants.updateOne({ _id: grants._id }, { $set: { grants: grants.grants } });
  }
});

it('clips expanded occurrences inclusively, filters before paging and only exposes published assignments, enrollments or eligible details', async () => {
  const { a, b, c, termId } = await fixture();
  await enroll(a);
  const first = await release(weekly(a));
  const mid = await release(exam(b, day(10)));
  const foreign = await release(weekly(c, 660));
  await draft(weekly(a, 720));
  const query = `termId=${termId}&from=${day(9)}&to=${day(23)}`;
  expect((await list(query)).meta.total).toBe(4);
  expect((await list(`${query}&status=PUBLISHED&pageSize=1&page=2`)).data).toMatchObject([foreign]);
  expect((await list(`${query}&status=DRAFT`, staff)).meta.total).toBe(1);
  expect((await list(query, 'teacher.ali')).data).toMatchObject([
    first,
    { ...mid, occurrences: [day(10)] },
  ]);
  expect((await list(query, 'teacher.sara')).data).toMatchObject([foreign]);
  expect((await list(query, 'student01')).data).toEqual([
    { ...first, occurrences: [day(9), day(16), day(23)] },
  ]);
  expect((await list(`termId=${termId}&from=${day(11)}&to=${day(15)}`)).data).toEqual([]);
  expect((await list(`offeringId=${b}`, 'student01')).data).toEqual([]);
  const details = `offeringId=${String(f.cs._id)}`;
  expect((await list(details, 'student10')).meta.total).toBe(3);
  expect((await list(details, 'student11')).data).toEqual([]);
  expect((await list(`termId=${String(f.cs.termId)}`, 'student10')).data).toEqual([]);
});

it('labels only scoped slots, without granting access to unrelated course or room records', async () => {
  const { a, b, c, termId } = await fixture();
  await enroll(a);
  const live = await release(weekly(a));
  await draft(weekly(b, 660, f.other));
  await release(weekly(c, 720, f.other));
  const query = `termId=${termId}&include=labels`;
  async function labeled(user: string) {
    const { data } = z
      .object({ data: timetableEntry.array() })
      .parse(await result(get(query, user)));
    return data;
  }
  const own = await labeled('student01');
  expect(own).toMatchObject([
    {
      ...live,
      courseCode: 'CS201',
      courseTitle: 'Data Structures',
      section: 'A',
      roomCode: 'C-12',
      teacherName: 'Ali Raza',
    },
  ]);
  expect(await labeled('teacher.ali')).toEqual(own);
  expect((await labeled(staff)).map((e) => e.courseCode)).toEqual(['CS201', 'CS202']);
  expect((await labeled('admin')).map((e) => e.courseCode)).toEqual(['CS201', 'CS202', 'EE201']);
  await problem(get(query, 'staff.finance'), 403, 'FORBIDDEN');
  await problem(get(`termId=${termId}&include=rosters`), 422, 'VALIDATION_FAILED');
});

it('serializes concurrent overlapping publications under the same term lock', async () => {
  const { a, c, termId } = await fixture();
  const x = await draft(weekly(a));
  const y = await draft(weekly(c));
  const race = await Promise.all([action('publish', x.id), action('publish', y.id)]);
  expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await db.slots.countDocuments({ termId, status: 'PUBLISHED' })).toBe(1);
  expect(await db.slots.countDocuments({ termId, status: 'DRAFT' })).toBe(1);
  expect(await db.locks.findOne({ key: `term:${termId}` })).toMatchObject({ serial: 3 });
  expect(await db.outbox.countDocuments({ resourceId: { $in: [x.id, y.id] } })).toBe(1);
});

it('preserves historical reads but rejects every write after term closure', async () => {
  const { a, termId } = await fixture();
  const row = await release(weekly(a));
  const pending = await draft(weekly(a, 600));
  await db.terms.updateOne({ _id: termId }, { $set: { status: 'CLOSED' } });
  for (const send of [
    () => create(weekly(a, 720)),
    () => action('edit', pending.id, { roomId: f.other }),
    () => action('publish', pending.id),
    () => action('replace', row.id, weekly(a), 2),
    () => action('cancel', row.id),
  ])
    await problem(send(), 409, 'TERM_LOCKED');
  expect((await list(`termId=${termId}`, 'teacher.ali')).data).toMatchObject([row]);
});
