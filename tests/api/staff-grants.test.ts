import { Types } from 'mongoose';
import { beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GET as dashboard } from '@/app/api/v1/dashboard/route';
import { GET as me } from '@/app/api/v1/me/route';
import { GET as registry } from '@/app/api/v1/registry/students/route';
import { GET as grants } from '@/app/api/v1/staff/grants/route';
import { PUT } from '@/app/api/v1/staff/[id]/grants/route';
import { POST as createUser } from '@/app/api/v1/users/route';
import { staffGrants } from '@/lib/auth';
import { models as db } from '@/lib/db/modelRegistry';
import { effectiveGrants, grantRecord, grantsSaved, registryStudent } from '@/modules/staff/dto';
import * as repo from '@/modules/staff/repo';
import { provisioned } from '@/modules/users/dto';
import { demoApi } from '../helpers/demoApi';

const request = demoApi('staff-test');
const registrar = 'staff.registrar';
const finance = 'staff.finance';
const paths = { 'staff/grants': grants, 'registry/students': registry, me, dashboard };
async function read(path: keyof typeof paths, user: string, query = '', fresh = false) {
  return paths[path](await request(path + query, user, { fresh }));
}
async function put(id: string, body: object, actor = 'admin', csrf = true) {
  const req = await request(`staff/${id}/grants`, actor, { method: 'PUT', body });
  if (!csrf) req.headers.delete('x-csrf-token');
  return PUT(req, { params: Promise.resolve({ id }) });
}
async function result(response: Promise<Response>, status = 200) {
  const res = await response;
  expect(res.status).toBe(status);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(res.headers.get('x-request-id')).toBe('staff-test');
  const json: unknown = await res.json();
  expect(json).toMatchObject(
    status >= 400 ? { error: { requestId: 'staff-test' } } : { meta: { requestId: 'staff-test' } },
  );
  return json;
}
async function single<T>(res: Promise<Response>, schema: z.ZodType<T>, status = 200) {
  return z.object({ data: schema }).parse(await result(res, status)).data;
}
async function load() {
  const cs = await db.programs.findOne({ code: 'BSCS' }).orFail();
  const ee = await db.programs.findOne({ code: 'BSEE' }).orFail();
  const Nadia = await db.users.findOne({ rollOrEmpId: registrar.toUpperCase() }).orFail();
  const other = await db.users.findOne({ rollOrEmpId: finance.toUpperCase() }).orFail();
  const student = await db.users.findOne({ rollOrEmpId: 'STUDENT01' }).orFail();
  const admin = await db.users.findOne({ role: 'ADMIN' }).orFail();
  return {
    cs: String(cs.departmentId),
    ee: String(ee.departmentId),
    program: String(cs._id),
    otherProgram: String(ee._id),
    id: String(Nadia._id),
    other: String(other._id),
    student: student._id,
    admin: admin._id,
  };
}
let f: Awaited<ReturnType<typeof load>>;
beforeAll(async () => {
  f = await load();
});
const body = (version: number, grants: readonly string[]) => ({
  version,
  departmentId: f.cs,
  grants,
  reason: '  Registrar shift  ',
});
const records = async (query: string) =>
  z
    .object({ data: grantRecord.array(), meta: z.object({ total: z.number() }) })
    .parse(await result(read('staff/grants', 'admin', query)));
async function newStaff(key: string) {
  const response = await request('users', 'admin', {
    body: {
      role: 'STAFF',
      email: `${key}@example.test`,
      rollOrEmpId: key,
      fullName: 'Registry Staff',
      departmentId: f.cs,
    },
  });
  return (await single(createUser(response), provisioned, 201)).user.id;
}

it('Admin creates a version-zero grant set and concurrent replacements have one winner', async () => {
  const id = await newStaff('newdesk');
  const filter = `?staffId=${id}`;
  expect(await records(filter)).toMatchObject({ data: [], meta: { total: 0 } });
  await result(put(id, body(1, [])), 412);
  const input = body(0, staffGrants);
  const saved = await single(put(id, input), grantsSaved);
  expect(saved).toEqual({
    staffId: id,
    departmentId: f.cs,
    grants: staffGrants,
    version: 1,
    requeuedCount: 0,
  });
  const recordsForId = await records(`${filter}&departmentId=${f.cs}`);
  expect(recordsForId).toMatchObject({
    data: [
      {
        staffId: id,
        version: 1,
        grants: staffGrants,
        grantedBy: String(f.admin),
        reason: 'Registrar shift',
      },
    ],
    meta: { total: 1 },
  });
  expect((await records(`${filter}&departmentId=${f.ee}`)).data).toEqual([]);
  const race = await Promise.all([put(id, body(1, ['registry.read'])), put(id, body(1, []))]);
  expect(race.map((r) => r.status).sort()).toEqual([200, 412]);
  expect(await result(put(id, input), 412)).toMatchObject({
    error: { code: 'STALE_VERSION', fields: { version: '2' } },
  });
  const record = await db.staffGrants.findOne({ staffId: id }).orFail();
  expect(record.version).toBe(2);
  expect(await db.users.findById(id)).toMatchObject({ role: 'STAFF', authVersion: 3, version: 3 });
  const audits = await db.audit.find({ entityId: record._id }).sort({ createdAt: 1 }).lean();
  expect(audits).toHaveLength(2);
  expect(audits[0]).toMatchObject({
    actorId: f.admin,
    requestId: 'staff-test',
    reason: 'Registrar shift',
    sanitizedDiff: { before: [], after: staffGrants, requeuedCount: 0 },
  });
  expect(audits[1]?.sanitizedDiff).toMatchObject({
    before: staffGrants,
    after: [...record.grants],
  });
});

it('accepts only the six distinct grants, matching Staff account and an explicit reason and version', async () => {
  const input = body(1, []);
  const invalid = [
    { version: -1 },
    { version: undefined },
    { version: '1' },
    { departmentId: f.ee },
    { reason: '' },
    { reason: '  ' },
    { reason: undefined },
    { role: 'ADMIN' },
    { grantedBy: String(f.admin) },
    { grants: 'registry.read' },
    { grants: ['registry.read', 'registry.read'] },
    ...[
      'finance.issue',
      'calendar.publish',
      'cases.decide',
      'notice.draft',
      'users.manage',
      'student',
      'custom',
    ].map((grant) => ({ grants: [grant] })),
  ];
  for (const change of invalid)
    expect(await result(put(f.id, { ...input, ...change }), 422)).toMatchObject({
      error: { code: 'VALIDATION_FAILED' },
    });
  await result(put(String(f.student), input), 422);
  await result(put('bad', input), 422);
  await result(put(new Types.ObjectId().toString(), input), 404);
  await result(put(f.id, input, 'admin', false), 403);
  await result(read('staff/grants', 'admin', '?unknown=true'), 422);
  await result(read('staff/grants', 'admin', '?staffId=bad'), 422);
  await result(read('registry/students', ''), 401);
  await result(put(f.id, input, ''), 401);
  for (const user of [registrar, finance, 'teacher.ali', 'student01']) {
    await result(put(f.id, {}, user), 403);
    if (!user.startsWith('staff.')) await result(read('staff/grants', user), 403);
  }
  await result(read('staff/grants', registrar, `?staffId=${f.other}`), 403);
  await result(read('staff/grants', registrar, `?departmentId=${f.ee}`), 403);
  expect(await single(read('staff/grants', registrar), effectiveGrants)).toMatchObject({
    departmentId: f.cs,
    grants: ['registry.read', 'calendar.draft', 'cases.triage'],
  });
});

it('T12: removing triage atomically returns review work to Admin, appends a private event and expires the old session', async () => {
  const account = await db.users.findById(f.id).lean().orFail();
  const prior = await db.staffGrants.findOne({ staffId: f.id }).lean().orFail();
  const issue = await db.cases
    .findOneAndUpdate(
      { caseNo: 'DEMO-CASE-01' },
      { $set: { status: 'REVIEW', assigneeId: f.id } },
      { returnDocument: 'after' },
    )
    .orFail();
  const input = body(prior.version, []);
  expect(JSON.stringify(await result(read('dashboard', registrar)))).toContain(issue.caseNo);
  try {
    vi.spyOn(repo, 'audit').mockImplementationOnce(() => {
      throw new Error('Audit unavailable');
    });
    await result(put(f.id, input), 500);
    expect(await db.cases.findById(issue._id)).toMatchObject({
      status: 'REVIEW',
      assigneeId: account._id,
    });
    expect(await db.users.findById(f.id)).toMatchObject({ authVersion: account.authVersion });
    expect(await db.caseEvents.countDocuments({ caseId: issue._id, visibility: 'INTERNAL' })).toBe(
      0,
    );
    const saved = await single(put(f.id, input), grantsSaved);
    expect(saved).toMatchObject({ grants: [], version: prior.version + 1, requeuedCount: 1 });
    const returned = await db.cases.findById(issue._id).lean();
    expect(returned).toMatchObject({ status: 'PENDING', version: issue.version + 1 });
    expect(returned).not.toHaveProperty('assigneeId');
    const event = await db.caseEvents
      .findOne({ caseId: issue._id, visibility: 'INTERNAL' })
      .orFail();
    expect(event).toMatchObject({ actorId: f.admin, stage: 'PENDING' });
    expect(event.text).toMatch(/scope revoked/i);
    expect(await db.audit.findOne({ entityId: prior._id })).toMatchObject({
      reason: 'Registrar shift',
      sanitizedDiff: { before: prior.grants, after: [], requeuedCount: 1 },
    });
    for (const path of ['me', 'dashboard', 'staff/grants', 'registry/students'] as const)
      await result(read(path, registrar), 401);
    expect(await single(read('staff/grants', registrar, '', true), effectiveGrants)).toEqual({
      grants: [],
      departmentId: f.cs,
      version: saved.version,
    });
    await result(read('registry/students', registrar), 403);
    expect(await result(read('dashboard', registrar))).toMatchObject({
      data: { grants: [], queues: [] },
    });
    expect(JSON.stringify(await result(read('me', registrar)))).not.toContain('cases.triage');
    const admin = await result(read('dashboard', 'admin'));
    expect(JSON.stringify(admin)).toContain(issue.caseNo);
    expect(JSON.stringify(admin)).not.toContain(event.text);
  } finally {
    await db.staffGrants.updateOne({ _id: prior._id }, { $set: { grants: prior.grants } });
    await result(read('me', registrar, '', true));
  }
});

it('reassigns forwarded work on a department change without reopening or changing resolved cases', async () => {
  const id = await newStaff('transferred');
  await db.staffGrants.create({
    staffId: id,
    departmentId: f.ee,
    grantedBy: f.admin,
    grants: ['cases.triage'],
    reason: 'Previous assignment',
  });
  for (const status of ['FORWARDED', 'REJECTED'] as const)
    await db.cases.create({
      caseNo: `DESK-${status}`,
      type: 'COMPLAINT',
      subject: 'Review',
      details: 'Details',
      studentId: f.student,
      departmentId: f.ee,
      assigneeId: id,
      status,
    });
  const saved = await single(put(id, body(1, ['cases.triage'])), grantsSaved);
  expect(saved.requeuedCount).toBe(1);
  const forwarded = await db.cases.findOne({ caseNo: 'DESK-FORWARDED' }).lean().orFail();
  expect(forwarded.status).toBe('FORWARDED');
  expect(forwarded).not.toHaveProperty('assigneeId');
  expect(await db.caseEvents.findOne({ caseId: forwarded._id })).toMatchObject({
    visibility: 'INTERNAL',
    stage: 'FORWARDED',
  });
  expect(await db.cases.countDocuments({ assigneeId: id, status: 'REJECTED', version: 1 })).toBe(1);
});

const students = async (query = '', user = registrar) => {
  const json = await result(read('registry/students', user, query));
  expect(JSON.stringify(json)).not.toMatch(
    /email|phone|address|attendance|marks|fee|invoice|result|password|teacher|@example|authVersion/i,
  );
  return z
    .object({
      data: registryStudent.array(),
      meta: z.object({ total: z.number(), page: z.number(), pageSize: z.number() }),
    })
    .parse(json);
};
it('registry projects academic identity and current registrations only, with stable scoped counts and pagination', async () => {
  const row = await students('?q=zoya');
  expect(row.data).toEqual([
    {
      id: String(f.student),
      fullName: 'Zoya Karim',
      rollOrEmpId: 'STUDENT01',
      departmentId: f.cs,
      programId: f.program,
      programCode: 'BSCS',
      semesterNo: 2,
      status: 'ACTIVE',
      registrations: [
        {
          courseCode: 'CS201',
          courseTitle: 'Data Structures',
          section: 'A',
          credits: 3,
          status: 'ENROLLED',
        },
        {
          courseCode: 'CS202',
          courseTitle: 'Programming Lab',
          section: 'A',
          credits: 2,
          status: 'ENROLLED',
        },
      ],
    },
  ]);
  expect((await students('?q=student01')).data).toEqual(row.data);
  const params = `?departmentId=${f.cs}&programId=${f.program}&semesterNo=2&status=ACTIVE&sort=-semesterNo`;
  const all = await students(params);
  expect(all.meta.total).toBe(11);
  expect(all.data.every((r) => r.departmentId === f.cs)).toBe(true);
  expect(all.data.map((r) => r.id)).toEqual(
    all.data
      .map((r) => r.id)
      .sort()
      .reverse(),
  );
  const next = await students(`${params}&page=2&pageSize=4`);
  expect(next.data).toEqual(all.data.slice(4, 8));
  expect(next.meta).toEqual({ page: 2, pageSize: 4, total: 11 });
  for (const q of [
    'q=STUDENT11',
    'q=student01%40example.test',
    'q=.*',
    'status=SUSPENDED',
    'semesterNo=3',
    `programId=${f.otherProgram}`,
  ])
    expect((await students(`?${q}`)).meta.total).toBe(0);
  const ee = await students(`?departmentId=${f.ee}`, 'admin');
  expect(ee.meta.total).toBe(2);
  expect(ee.data.every((r) => r.programCode === 'BSEE')).toBe(true);
  expect((await students('?q=STUDENT11', 'admin')).data[0]?.registrations).toMatchObject([
    { courseCode: 'EE201' },
  ]);
});

it('rejects other departments, ungranted roles and non-academic filters, and reloads live grants on every request', async () => {
  for (const user of ['teacher.ali', 'student01', finance])
    await result(read('registry/students', user), 403);
  expect(
    await result(read('registry/students', registrar, `?departmentId=${f.ee}`), 403),
  ).toMatchObject({ error: { code: 'FORBIDDEN' } });
  for (const q of [
    'role=STAFF',
    'programId=bad',
    'semesterNo=-1',
    'email=private',
    'pageSize=101',
    'status=PENDING',
    'sort=email',
  ])
    await result(read('registry/students', registrar, `?${q}`), 422);
  const row = await db.staffGrants.findOne({ staffId: f.other }).lean().orFail();
  try {
    await db.staffGrants.updateOne({ _id: row._id }, { $set: { grants: ['registry.read'] } });
    expect((await students('', finance)).meta.total).toBe(2);
    expect(JSON.stringify(await result(read('me', finance)))).toContain('registry.read');
    expect(await result(read('dashboard', finance))).toMatchObject({
      data: { grants: ['registry.read'] },
    });
    await db.staffGrants.updateOne({ _id: row._id }, { $set: { departmentId: f.cs } });
    await result(read('registry/students', finance), 403);
    expect(JSON.stringify(await result(read('me', finance)))).not.toContain('registry.read');
    expect(await result(read('dashboard', finance))).toMatchObject({
      data: { queues: [], grants: [] },
    });
  } finally {
    await db.staffGrants.updateOne(
      { _id: row._id },
      { $set: { grants: row.grants, departmentId: row.departmentId } },
    );
  }
});
