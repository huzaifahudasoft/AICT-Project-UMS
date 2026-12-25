import { Types } from 'mongoose';
import { expect, it } from 'vitest';
import { z } from 'zod';
import * as courses from '@/app/api/v1/courses/route';
import { PATCH as update } from '@/app/api/v1/courses/[id]/route';
import * as departments from '@/app/api/v1/departments/route';
import * as programs from '@/app/api/v1/programs/route';
import * as rooms from '@/app/api/v1/rooms/route';
import * as policies from '@/app/api/v1/policies/route';
import * as settings from '@/app/api/v1/settings/route';
import { models } from '@/lib/db/modelRegistry';
import * as dto from '@/modules/catalog/dto';
import { demoApi } from '../helpers/demoApi';

const routes = { departments, programs, rooms, courses, policies };
const request = demoApi('catalog-test');
async function get(path: keyof typeof routes, query = '', user = 'admin') {
  return routes[path].GET(await request(path + query, user));
}
async function post(path: keyof typeof routes, body: object, user = 'admin', version?: number) {
  return routes[path].POST(
    await request(path, user, { body, ...(version !== undefined && { version }) }),
  );
}
async function patch(id: string, body: object, version?: number, user = 'admin') {
  const req = await request(`courses/${id}`, user, {
    method: 'PATCH',
    body,
    ...(version !== undefined && { version }),
  });
  return update(req, { params: Promise.resolve({ id }) });
}
async function configure(body: object, user = 'admin', version?: number) {
  return settings.PATCH(
    await request('settings', user, {
      method: 'PATCH',
      body,
      ...(version !== undefined && { version }),
    }),
  );
}
async function result(response: Promise<Response>, expected = 200) {
  const res = await response;
  expect(res.status).toBe(expected);
  expect(res.headers.get('x-request-id')).toBe('catalog-test');
  expect(res.headers.get('cache-control')).toBe('no-store');
  const json: unknown = await res.json();
  expect(JSON.stringify(json)).not.toMatch(
    /changedBy|passwordHash|authVersion|MongoServerError|E11000|ums_session/,
  );
  expect(json).toMatchObject(
    expected < 400
      ? { meta: { requestId: 'catalog-test' } }
      : { error: { requestId: 'catalog-test' } },
  );
  return json;
}
async function single<T>(response: Promise<Response>, schema: z.ZodType<T>, expected = 201) {
  return z.object({ data: schema }).parse(await result(response, expected)).data;
}
const cs = async () => String((await models.departments.findOne({ code: 'CS' }).orFail())._id);
const draft = { code: 'ma410', title: 'Numerical Methods', creditHours: 3 };
const scale = {
  code: 'default-2026',
  threshold: '78.25',
  creditCap: 20,
  qaMinimum: 6,
  bands: [
    { min: '80', letter: 'A', points: '4.00' },
    { min: '60', letter: 'B+', points: '3.30' },
    { min: '0', letter: 'F', points: '0.00' },
  ],
};

it('T02 / B02: normalizes unique codes, refreshes dependent choices and audits atomic creates', async () => {
  const dept = { code: ' ma ', name: 'Mathematics' };
  const { id: departmentId } = await single(post('departments', dept), dto.department);
  expect(await result(get('departments', '?q=math'))).toMatchObject({
    data: [{ id: departmentId, code: 'MA', status: 'ACTIVE' }],
    meta: { page: 1, pageSize: 25, total: 1 },
  });
  const degree = { departmentId, code: 'bsma', name: 'BS Mathematics', totalSemesters: 8 };
  const program = await single(post('programs', degree), dto.program);
  expect(await result(get('programs', `?departmentId=${departmentId}`))).toMatchObject({
    data: [{ ...program, code: 'BSMA' }],
    meta: { total: 1 },
  });
  expect(
    JSON.stringify(await result(get('programs', `?departmentId=${await cs()}`))),
  ).not.toContain(program.id);
  const hall = { code: 'n-203', building: 'North', capacity: 45 };
  const room = await single(post('rooms', hall), dto.room);
  expect(await result(get('rooms', '?building=north&minCapacity=40'))).toMatchObject({
    data: [{ ...room, code: 'N-203' }],
  });
  const input = { ...draft, departmentId };
  const course = await single(post('courses', input), dto.course);
  expect(
    await result(get('courses', `?departmentId=${departmentId}&q=methods&status=ACTIVE`)),
  ).toMatchObject({
    data: [{ ...course, code: 'MA410', dependentCounts: { offerings: 0, enrollments: 0 } }],
  });
  for (const [name, body] of [
    ['departments', dept],
    ['programs', degree],
    ['rooms', hall],
    ['courses', input],
  ] as const) {
    expect(
      await result(post(name, { ...body, code: body.code.trim().toUpperCase() }), 409),
    ).toMatchObject({ error: { code: 'DUPLICATE' } });
  }
  const entries = await models.audit
    .find({ entityId: { $in: [departmentId, program.id, room.id, course.id] } })
    .lean();
  expect(entries.map((e) => e.action).sort()).toEqual([
    'courses.create',
    'departments.create',
    'programs.create',
    'rooms.create',
  ]);
  expect(entries.every((e) => e.actorId && e.requestId === 'catalog-test')).toBe(true);
});

it('T02: paginates the filtered catalog and refuses archive of both published and draft dependencies', async () => {
  expect(
    await result(get('courses', `?departmentId=${await cs()}&q=cs20&sort=-code&page=2&pageSize=1`)),
  ).toMatchObject({
    data: [{ code: 'CS202', dependentCounts: { offerings: 1, enrollments: 1 } }],
    meta: { page: 2, pageSize: 1, total: 3 },
  });
  for (const [code, enrollments] of [
    ['CS201', 9],
    ['CS203', 0],
  ] as const) {
    const { id, version } =
      z.object({ data: dto.course.array() }).parse(await result(get('courses', `?q=${code}`)))
        .data[0] ?? {};
    if (!id) throw new Error('Missing referenced course');
    const denied = await result(patch(id, { status: 'ARCHIVED' }, version), 409);
    expect(denied).toMatchObject({
      error: { code: 'CONFLICT', dependentCounts: { offerings: 1, enrollments } },
    });
    expect(await models.courses.findById(id)).toMatchObject({ status: 'ACTIVE', version });
    expect(await models.audit.countDocuments({ entity: 'courses', entityId: id })).toBe(0);
  }
});

it('requires If-Match, serializes concurrent edits and archives only without live offerings', async () => {
  const { id } = await single(
    post('courses', { ...draft, departmentId: await cs(), code: 'CS990' }),
    dto.course,
  );
  const archive = { status: 'ARCHIVED' };
  expect(await result(patch(id, archive), 428)).toMatchObject({
    error: { code: 'PRECONDITION_REQUIRED' },
  });
  const race = await Promise.all([
    patch(id, { creditHours: 4 }, 1),
    patch(id, { creditHours: 5 }, 1),
  ]);
  expect(race.map((r) => r.status).sort()).toEqual([200, 412]);
  expect(await result(patch(id, archive, 1), 412)).toMatchObject({
    error: { code: 'STALE_VERSION', fields: { version: '2' } },
  });
  expect(await single(patch(id, archive, 2), dto.course, 200)).toMatchObject({
    status: 'ARCHIVED',
    version: 3,
  });
  expect(await result(get('courses', '?status=ARCHIVED&q=CS990'))).toMatchObject({
    data: [{ id }],
  });
  expect(await result(get('courses', '?q=CS990', 'student01'))).toMatchObject({
    data: [],
    meta: { total: 0 },
  });
  expect(await models.audit.countDocuments({ entityId: id })).toBe(3);
  await expect(models.courses.deleteOne({ _id: id }).exec()).rejects.toThrow(/deletion forbidden/);
  const prior = await models.courses.findOne({ code: 'CS101' }).orFail();
  expect(await result(patch(String(prior._id), archive, prior.version))).toMatchObject({
    data: { status: 'ARCHIVED', dependentCounts: { offerings: 0 } },
  });
  expect(await models.offerings.countDocuments({ courseId: prior._id })).toBe(1);
});

it('checks room versions and preserves the capacity of published schedules', async () => {
  const { id } = await single(
    post('rooms', { code: 'Z-1', building: 'West', capacity: 20 }),
    dto.room,
  );
  await result(post('rooms', { id, capacity: 30 }), 428);
  expect(
    await single(post('rooms', { id, capacity: 31, version: 1 }), dto.room, 200),
  ).toMatchObject({ version: 2, capacity: 31 });
  expect(await result(post('rooms', { id, capacity: 30 }, 'admin', 1), 412)).toMatchObject({
    error: { code: 'STALE_VERSION' },
  });
  expect(await result(post('rooms', { id, building: 'Central' }, 'admin', 2))).toMatchObject({
    data: { version: 3, building: 'Central' },
  });
  const booked = await models.rooms.findOne({ code: 'C-12' }).orFail();
  await result(
    post('rooms', { id: String(booked._id), capacity: 2, version: booked.version }),
    409,
  );
});

it('rejects invalid references, ranges, paths, extra fields and unapproved filters', async () => {
  const archived = await models.departments.create({
    code: 'OLD',
    name: 'Retired',
    status: 'ARCHIVED',
  });
  for (const departmentId of [String(archived._id), new Types.ObjectId().toString(), 'bad']) {
    await result(
      post('programs', { departmentId, code: 'OLD', name: 'Invalid', totalSemesters: 8 }),
      422,
    );
    await result(post('courses', { departmentId, ...draft }), 422);
  }
  const departmentId = await cs();
  for (const totalSemesters of [0, 17, 1.5])
    await result(
      post('programs', { departmentId, code: 'CT', name: 'Invalid', totalSemesters }),
      422,
    );
  for (const creditHours of [0, 13, 1.5, '3'])
    await result(post('courses', { ...draft, departmentId, creditHours }), 422);
  for (const capacity of [0, 1.75])
    await result(post('rooms', { code: 'R', building: 'West', capacity }), 422);
  await result(post('departments', { code: 'ENG', name: 'Test', role: 'ADMIN' }), 422);
  await result(post('rooms', { code: 'R', building: '  ', capacity: 20 }), 422);
  await result(patch('invalid-id', { status: 'ARCHIVED' }, 1), 422);
  await result(patch(new Types.ObjectId().toString(), { status: 'ARCHIVED' }, 1), 404);
  await result(patch(new Types.ObjectId().toString(), { dependentCounts: {} }, 1), 422);
  for (const q of ['page=0', 'pageSize=101', 'sort=version', 'status=SUSPENDED', 'role=ADMIN'])
    await result(get('courses', `?${q}`), 422);
  expect(await result(get('courses', '?q=.*'))).toMatchObject({ data: [] });
});

it.each(['student01', 'teacher.ali', 'staff.registrar'])(
  'limits %s to active departmental options without counts and denies all management',
  async (user) => {
    const departmentId = await cs();
    const other = await models.departments.findOne({ code: 'EE' }).orFail();
    expect(await result(get('departments', '', user))).toMatchObject({
      data: [{ id: departmentId, code: 'CS' }],
    });
    expect(await result(get('programs', '', user))).toMatchObject({ data: [{ code: 'BSCS' }] });
    await result(get('programs', `?departmentId=${String(other._id)}`, user), 403);
    const data = await result(get('courses', '', user));
    expect(JSON.stringify(data)).not.toMatch(/dependentCounts|EE201|ARCHIVED/);
    await result(get('rooms', '', user), user === 'student01' ? 403 : 200);
    for (const resource of ['departments', 'programs', 'rooms', 'courses', 'policies'] as const)
      expect(await result(post(resource, {}, user), 403)).toMatchObject({
        error: { code: 'FORBIDDEN' },
      });
    expect(await result(patch(departmentId, { status: 'ARCHIVED' }, 1, user), 403)).toMatchObject({
      error: { code: 'FORBIDDEN' },
    });
    expect(await result(configure({ branding: 'Forbidden' }, user), 403)).toMatchObject({
      error: { code: 'FORBIDDEN' },
    });
  },
);

it('requires login, CSRF and a live calendar grant for a Staff room lookup', async () => {
  await result(get('departments', '', ''), 401);
  await result(get('policies', '', 'firstlogin'), 403);
  await result(get('rooms', '', 'staff.finance'), 403);
  const req = await request('settings', 'admin', {
    method: 'PATCH',
    body: { branding: 'Unchanged' },
  });
  req.headers.delete('x-csrf-token');
  await result(settings.PATCH(req), 403);
  const grant = await models.staffGrants.findOne({ grants: 'calendar.draft' }).orFail();
  try {
    await models.staffGrants.updateOne({ _id: grant._id }, { $set: { grants: [] } });
    await result(get('rooms', '', 'staff.registrar'), 403);
    expect(await result(get('programs', '', 'staff.registrar'))).toMatchObject({ data: [] });
  } finally {
    await models.staffGrants.updateOne({ _id: grant._id }, { $set: { grants: [...grant.grants] } });
  }
});

it('allocates immutable sequential revisions without changing the active term policy', async () => {
  const before = await models.policies
    .findOne({ code: 'DEFAULT-2026', revision: 1 })
    .lean()
    .orFail();
  const next = await Promise.all(
    [scale, { ...scale, threshold: 1 }].map((input) => single(post('policies', input), dto.policy)),
  );
  expect(next.map((p) => p.revision).sort()).toEqual([2, 3]);
  expect(next[0]).toMatchObject({
    code: 'DEFAULT-2026',
    threshold: '78.25',
    active: false,
    bands: scale.bands,
  });
  expect(await models.policies.findById(before._id).lean()).toEqual(before);
  await expect(
    models.policies.updateOne({ _id: before._id }, { $set: { creditCap: 30 } }).exec(),
  ).rejects.toThrow(/append-only/);
  expect(await result(get('policies', '?q=default'))).toMatchObject({
    data: [{ revision: 3 }, { revision: 2 }, { revision: 1, active: true }],
  });
  expect(await result(get('policies', '', 'teacher.ali'))).toMatchObject({
    data: [{ revision: 1, active: true, threshold: '75' }],
    meta: { total: 1 },
  });
  expect(
    await result(post('policies', { ...scale, code: 'fall', threshold: 100, creditCap: 30 }), 201),
  ).toMatchObject({ data: { revision: 1 } });
});

it('validates grade letters, decimals, order, floor and policy limits', async () => {
  const [top, mid, base] = scale.bands;
  for (const edit of [
    { revision: 2 },
    { threshold: '100.0001' },
    { threshold: -1 },
    { creditCap: 0 },
    { creditCap: 31 },
    { qaMinimum: 4 },
    { bands: [] },
    { bands: [mid, top, base] },
    { bands: [top, top, base] },
    { bands: [top, mid] },
    { bands: [{ ...top, extra: true }, base] },
    { bands: [{ ...top, letter: 'BAD' }, base] },
    { bands: [{ ...top, points: '4.01' }, base] },
    { bands: [{ ...top, min: 'bad' }, base] },
  ]) {
    expect(await result(post('policies', { ...scale, ...edit }), 422)).toMatchObject({
      error: { code: 'VALIDATION_FAILED' },
    });
  }
});

it('saves only typed settings, merges contact changes and audits keys without personal data', async () => {
  const values = {
    branding: 'West University',
    timezone: 'Asia/Karachi',
    serviceCategories: ['Records', 'Housing'],
    contact: { email: 'help@example.test', phone: '+92 21 1234567', address: 'Main Campus' },
  };
  const partial = await single(
    configure({ contact: { email: values.contact.email } }),
    dto.settings,
    200,
  );
  expect(partial.contact).toEqual({ email: values.contact.email, phone: '', address: '' });
  const first = await single(configure(values), dto.settings, 200);
  expect(first).toMatchObject(values);
  const next = await single(
    configure({ contact: { address: 'West Campus' } }, 'admin', first.version),
    dto.settings,
    200,
  );
  expect(next.contact).toEqual({ ...values.contact, address: 'West Campus' });
  await result(configure({ branding: 'Unexpected' }, 'admin', first.version), 412);
  for (const edit of [
    { timezone: 'Mars/Crater' },
    { timezone: '+05:00' },
    { serviceCategories: [] },
    { serviceCategories: ['  '] },
    { branding: '<script>bad</script>' },
    { branding: 'javascript:bad' },
    { contact: { name: 'Other' } },
    { contact: { email: 'bad' } },
    { contact: { phone: 'not-a-number' } },
    { contact: { address: '<img>' } },
    { serviceCategories: ['<svg>'] },
    { script: 'invalid' },
  ])
    await result(configure(edit), 422);
  expect(
    await single(settings.GET(await request('settings', 'student01')), dto.settings, 200),
  ).toEqual(next);
  const audit = await models.audit.find({ entity: 'settings' }).lean();
  expect(audit).toHaveLength(6);
  expect(JSON.stringify(audit)).not.toContain(values.contact.email);
});
