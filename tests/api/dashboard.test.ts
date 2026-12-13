import { randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { POST as login } from '@/app/api/v1/auth/login/route';
import { GET } from '@/app/api/v1/dashboard/route';
import { hashPassword, temporaryPassword } from '@/lib/auth/password';
import { assertDbReady } from '@/lib/db/connection';
import { demoAccounts, seedDemo } from '@/lib/db/demo';
import { models } from '@/lib/db/modelRegistry';
import { withTransaction } from '@/lib/db/transaction';
import { utcToCampus } from '@/lib/time';
import { dashboard } from '@/modules/reports/dto';
import { migrate } from '../../scripts/migrate';
import { startMongoReplSet } from '../helpers/mongoReplSet';

const origin = 'https://campus.example.test';
const password = temporaryPassword();
let server: Awaited<ReturnType<typeof startMongoReplSet>>;
const sessions = new Map<string, string>();

beforeAll(async () => {
  server = await startMongoReplSet();
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('APP_ORIGIN', origin);
  vi.stubEnv('MONGODB_URI', server.database().uri);
  vi.stubEnv('SESSION_SECRET', randomUUID());
  vi.stubEnv('DEMO_MODE', 'false');
  const db = await assertDbReady();
  await migrate(db);
  const passwordHash = await hashPassword(password);
  const admin = new Types.ObjectId();
  const accounts = [
    ...demoAccounts(),
    {
      _id: admin,
      role: 'ADMIN',
      email: 'admin@example.test',
      fullName: 'Admin',
      rollOrEmpId: 'ADMIN',
      mustChangePassword: false,
    },
  ];
  await models.users.insertMany(
    accounts.map((row) => ({
      ...row,
      passwordHash,
      status: 'ACTIVE',
      theme: 'SYSTEM',
      authVersion: 1,
    })),
  );
  const policy = await models.policies.findOne().orFail();
  await withTransaction((session) => seedDemo(db, session, admin, policy._id));
}, 180_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await mongoose.disconnect();
  await server.stop();
});

async function request(user = '', query = '') {
  if (user && !sessions.has(user)) {
    const result = await login(
      new Request(`${origin}/api/v1/auth/login`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ login: `${user}@example.test`, password }),
      }),
    );
    expect(result.status).toBe(200);
    sessions.set(user, result.headers.get('set-cookie')?.split(';')[0] ?? '');
  }
  return GET(
    new Request(`${origin}/api/v1/dashboard${query}`, {
      headers: { cookie: sessions.get(user) ?? '', 'x-request-id': 'scoped-dashboard' },
    }),
  );
}

async function read(user: string, query = '') {
  const result = await request(user, query);
  expect(result.status).toBe(200);
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(result.headers.get('x-request-id')).toBe('scoped-dashboard');
  const { data } = z
    .strictObject({
      data: dashboard,
      meta: z.strictObject({ requestId: z.literal('scoped-dashboard') }),
    })
    .parse(await result.json());
  expect(JSON.stringify(data)).not.toMatch(
    /passwordHash|authVersion|@example|private notes|qaAnswers/i,
  );
  return data;
}

it('requires an unlocked, authenticated session and a valid term', async () => {
  expect((await request()).status).toBe(401);
  expect((await request('firstlogin')).status).toBe(403);
  expect((await request('admin', '?termId=no')).status).toBe(422);
  expect((await request('admin', `?termId=${new Types.ObjectId().toString()}`)).status).toBe(404);
});

it.each(['teacher.ali', 'student02', 'staff.registrar'])(
  'rejects %s attempts to select Admin metrics or override ownership',
  async (user) => {
    for (const query of [
      'role=ADMIN',
      'metrics=activeUsersByRole',
      'userId=admin',
      'departmentId=x',
      'grant=finance.post',
    ]) {
      const result = await request(user, `?${query}`);
      expect(result.status).toBe(422);
      expect(await result.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    }
    const data = await read(user);
    for (const key of [
      'activeUsersByRole',
      'fees',
      'pendingApprovals',
      'liveOfferings',
      'approvals',
    ])
      expect(data).not.toHaveProperty(key);
  },
);

it('aggregates real Admin counts per term, oldest decisions first and nets unreversed receipts', async () => {
  const original = await models.cases.findOne({ caseNo: 'DEMO-CASE-01' }).lean().orFail();
  const earlier = mongoose.now();
  earlier.setTime(0);
  const more = await models.cases.create({
    caseNo: 'OLDER',
    studentId: original.studentId,
    departmentId: original.departmentId,
    type: 'GENERAL',
    status: 'PENDING',
    subject: 'Earlier request',
    details: 'Details',
    createdAt: earlier,
  });
  const receipt = await models.receipts.findOne({ reference: 'DEMO-STUDENT02-1' }).orFail();
  try {
    const data = await read('admin');
    expect(data).toMatchObject({
      role: 'ADMIN',
      term: { code: 'SPRING-2026' },
      activeUsersByRole: [
        { role: 'ADMIN', count: 1 },
        { role: 'TEACHER', count: 2 },
        { role: 'STUDENT', count: 13 },
        { role: 'STAFF', count: 2 },
      ],
      liveOfferings: 3,
      enrollment: [
        { code: 'CS201', enrolled: 9 },
        { code: 'CS202', enrolled: 1 },
        { code: 'EE201', enrolled: 1 },
      ],
      fees: { invoicedMinor: 15_000_000, collectedMinor: 7_500_000, outstandingMinor: 7_500_000 },
      pendingApprovals: 2,
      approvals: [{ reference: 'OLDER' }, { reference: 'DEMO-CASE-01' }],
    });
    await models.receipts.updateOne({ _id: receipt._id }, { $set: { reversedAt: mongoose.now() } });
    expect(await read('admin')).toMatchObject({ fees: { outstandingMinor: 10_000_000 } });
    expect(await read('student02')).toMatchObject({ unpaidMinor: 5_000_000 });
    const prior = await models.terms.findOne({ status: 'CLOSED' }).orFail();
    expect(await read('admin', `?termId=${String(prior._id)}`)).toMatchObject({
      liveOfferings: 0,
      enrollment: [{ code: 'CS101', enrolled: 5 }],
      fees: { outstandingMinor: 0 },
    });
  } finally {
    await models.receipts.updateOne({ _id: receipt._id }, { $unset: { reversedAt: 1 } });
    await more.deleteOne();
  }
});

it('only shows assigned sections, campus-day classes and missing eligible sheets to each Teacher', async () => {
  const data = await read('teacher.ali');
  expect(data).toMatchObject({
    role: 'TEACHER',
    today: utcToCampus(new Date()).date,
    sections: [
      { code: 'CS201', occupied: 9, capacity: 10 },
      { code: 'CS202', occupied: 1, capacity: 30 },
    ],
    todayClasses: [
      { code: 'CS201', room: 'C-12', startMin: 540 },
      { code: 'CS202', room: 'LAB-01', startMin: 600 },
    ],
    publication: { published: 10, total: 10 },
  });
  if (data.role !== 'TEACHER') throw new Error('Teacher data required');
  expect(data.incompleteAttendanceCount).toBe(data.incompleteAttendance.length);
  expect(
    data.incompleteAttendance.filter((row) => row.date < data.today).map((row) => row.code),
  ).toEqual(Array<string>(5).fill('CS202'));
  expect(await read('teacher.sara')).toMatchObject({
    sections: [{ code: 'EE201', published: 0 }],
    todayClasses: [],
    incompleteAttendance: [],
    publication: { published: 0, total: 1 },
  });
  expect(JSON.stringify(data)).not.toMatch(/EE201|CS203|unpaidMinor|staff|notices|marks/);
});

it('keeps grades, seats, window, agenda, balance and still-active section notices student-owned', async () => {
  const student = await read('student01');
  if (student.role !== 'STUDENT') throw new Error('Student data required');
  expect(student.nextClass?.code).toMatch(/^CS20[12]$/);
  expect(student).toMatchObject({
    role: 'STUDENT',
    gpa: '3.58',
    cgpa: '3.36',
    creditLoad: 5,
    creditCap: 18,
    unpaidMinor: 0,
    enrollmentWindow: { status: 'OPEN' },
    attendance: [
      { display: '75.00%', total: 4, belowThreshold: false },
      { display: 'Not recorded', total: 0, belowThreshold: false },
    ],
    agenda: [{ code: 'CS201' }, { code: 'CS202' }],
    notices: [{ title: 'Data Structures lab preparation' }],
  });
  const other = await read('student11');
  expect(other).toMatchObject({
    gpa: '-',
    cgpa: '-',
    unpaidMinor: 5_000_000,
    provisional: true,
    enrollmentWindow: { status: 'CLOSED' },
    agenda: [],
    nextClass: null,
    notices: [],
  });
  expect(JSON.stringify(other)).not.toMatch(/CS201|CS202|student0/i);
});

it('recomputes short attendance from saved dated evidence and the term policy, not scheduled slots', async () => {
  const data = await read('student02');
  expect(data).toMatchObject({
    threshold: '75',
    creditLoad: 3,
    unpaidMinor: 2_500_000,
    attendance: [{ code: 'CS201', present: 3, total: 5, display: '60.00%', belowThreshold: true }],
  });
  if (data.role !== 'STUDENT') throw new Error('Student data required');
  const evidence = data.attendance[0]?.evidence ?? [];
  expect(evidence.map((e) => e.status)).toEqual([
    'PRESENT',
    'PRESENT',
    'PRESENT',
    'ABSENT',
    'ABSENT',
  ]);
  expect(evidence.map((e) => e.date)).toEqual(evidence.map((e) => e.date).sort());
  const policy = await models.policies.findOne().orFail();
  const enrollment = await models.enrollments
    .findOne({ studentId: data.userId, termId: data.term?.id ?? '' })
    .orFail();
  const entry = await models.attendance
    .findOne({ enrollmentId: enrollment._id, status: 'ABSENT' })
    .orFail();
  try {
    await models.attendance.updateOne({ _id: entry._id }, { $set: { status: 'PRESENT' } });
    expect(await read('student02')).toMatchObject({
      attendance: [{ display: '80.00%', belowThreshold: false }],
    });
    await models.policies.updateOne(
      { _id: policy._id },
      { $set: { threshold: Types.Decimal128.fromString('80.001') } },
    );
    expect(await read('student02')).toMatchObject({ attendance: [{ belowThreshold: true }] });
  } finally {
    await models.attendance.updateOne({ _id: entry._id }, { $set: { status: 'ABSENT' } });
    await models.policies.updateOne({ _id: policy._id }, { $set: { threshold: policy.threshold } });
  }
});

it('limits the Staff desk to granted departments and distinguishes assignment, complaint and handoff', async () => {
  const finance = await read('staff.finance');
  expect(finance).toMatchObject({
    role: 'STAFF',
    department: 'Electrical Engineering',
    grants: ['finance.draft', 'finance.post'],
    queues: [
      { grant: 'finance.draft', count: 0 },
      { grant: 'finance.post', count: 1, items: [{ reference: 'DEMO-STUDENT11', next: 'POST' }] },
    ],
  });
  expect(JSON.stringify(finance)).not.toMatch(/registry|case|student0|attendance|gpa/i);
  const registrar = await read('staff.registrar');
  expect(registrar).toMatchObject({
    department: 'Computer Science',
    queues: [
      { grant: 'registry.read', count: 11 },
      { grant: 'calendar.draft', count: 0 },
      { grant: 'cases.triage', items: [{ reference: 'DEMO-CASE-01', next: 'CLAIM' }] },
    ],
  });
  expect(JSON.stringify(registrar)).not.toMatch(
    /finance|student11|student12|Residence Hall|attendance|gpa/i,
  );
  const row = await models.cases.findOne({ caseNo: 'DEMO-CASE-01' }).orFail();
  try {
    await models.cases.updateOne({ _id: row._id }, { $set: { type: 'COMPLAINT' } });
    expect(JSON.stringify(await read('staff.registrar'))).not.toContain(row.caseNo);
    await models.cases.updateOne(
      { _id: row._id },
      { $set: { assigneeId: new Types.ObjectId(registrar.userId), status: 'REVIEW' } },
    );
    expect(JSON.stringify(await read('staff.registrar'))).toContain('REVIEW');
    await models.cases.updateOne({ _id: row._id }, { $set: { status: 'FORWARDED' } });
    expect(JSON.stringify(await read('staff.registrar'))).toContain('AWAITING_ADMIN');
  } finally {
    await models.cases.updateOne(
      { _id: row._id },
      { $set: { type: row.type, status: row.status }, $unset: { assigneeId: 1 } },
    );
  }
});

it('drops all Staff counters and rows immediately on grant loss without a new login', async () => {
  const { userId } = await read('staff.registrar');
  const grant = await models.staffGrants.findOne({ staffId: userId }).orFail();
  try {
    await models.staffGrants.updateOne({ _id: grant._id }, { $set: { grants: [] } });
    const data = await read('staff.registrar');
    expect(data).toMatchObject({
      role: 'STAFF',
      department: 'Computer Science',
      grants: [],
      queues: [],
    });
    expect(JSON.stringify(data)).not.toMatch(
      /registry|finance|cases?|triage|invoice|fees|voucher|attendance|students?|count|CS201/i,
    );
  } finally {
    await models.staffGrants.updateOne({ _id: grant._id }, { $set: { grants: [...grant.grants] } });
  }
});

it('excludes superseded and future publications from both averages', async () => {
  const student = await read('student01');
  const result = await models.results.findOne({ studentId: student.userId, credits: 2 }).orFail();
  const future = mongoose.now();
  future.setUTCFullYear(future.getUTCFullYear() + 1);
  try {
    for (const update of [{ current: false }, { current: true, publishedAt: future }]) {
      await models.results.updateOne({ _id: result._id }, { $set: update });
      expect(await read('student01')).toMatchObject({
        gpa: '3.30',
        cgpa: '3.15',
        provisional: true,
      });
    }
  } finally {
    await models.results.updateOne(
      { _id: result._id },
      { $set: { current: true, publishedAt: result.publishedAt } },
    );
  }
});

it('separates published student audiences from own department notice drafts and expired posts', async () => {
  const { userId } = await read('staff.registrar');
  const grant = await models.staffGrants.findOne({ staffId: userId }).orFail();
  const other = await models.departments.findOne({ code: 'EE' }).orFail();
  const common = {
    authorId: grant.staffId,
    body: 'Campus bulletin',
    audience: 'DEPARTMENT',
    status: 'DRAFT',
    targetId: grant.departmentId,
  };
  const rows = await models.announcements.insertMany([
    { ...common, title: 'Own draft' },
    { ...common, title: 'Other author', authorId: grant.grantedBy },
    { ...common, title: 'Other department', targetId: other._id },
    {
      ...common,
      title: 'Expired',
      status: 'PUBLISHED',
      publishedAt: mongoose.now(),
      expiresAt: mongoose.now(),
    },
    { ...common, title: 'For CS students', status: 'PUBLISHED', publishedAt: mongoose.now() },
  ]);
  try {
    await models.staffGrants.updateOne({ _id: grant._id }, { $set: { grants: ['notices.draft'] } });
    expect(await read('staff.registrar')).toMatchObject({
      queues: [
        {
          grant: 'notices.draft',
          count: 1,
          items: [{ title: 'Own draft', next: 'AWAITING_ADMIN' }],
        },
      ],
    });
    expect(await read('student01')).toMatchObject({
      notices: [{ title: 'For CS students' }, { title: 'Data Structures lab preparation' }],
    });
    expect(await read('student11')).toMatchObject({ notices: [] });
  } finally {
    await models.staffGrants.updateOne({ _id: grant._id }, { $set: { grants: [...grant.grants] } });
    await models.announcements.deleteMany({ _id: { $in: rows.map((row) => row._id) } });
  }
});
