import { createHash, createHmac, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GET as csrf } from '@/app/api/v1/auth/csrf/route';
import { POST as login } from '@/app/api/v1/auth/login/route';
import { POST as logout } from '@/app/api/v1/auth/logout/route';
import { POST as change } from '@/app/api/v1/auth/password/route';
import { GET as session } from '@/app/api/v1/auth/session/route';
import { GET as me, PATCH as updateMe } from '@/app/api/v1/me/route';
import { POST as selfReset } from '@/app/api/v1/me/password-reset/route';
import { GET as users, POST as create } from '@/app/api/v1/users/route';
import { PATCH as update } from '@/app/api/v1/users/[id]/route';
import { POST as reset } from '@/app/api/v1/users/[id]/reset-password/route';
import { POST as revoke } from '@/app/api/v1/users/[id]/revoke-sessions/route';
import { hashPassword, temporaryPassword } from '@/lib/auth/password';
import { assertDbReady } from '@/lib/db/connection';
import { models } from '@/lib/db/modelRegistry';
import { sessionData } from '@/modules/auth/dto';
import { destination } from '@/modules/auth/policy';
import { directoryEntry, profile, provisioned } from '@/modules/users/dto';
import { migrate } from '../../scripts/migrate';
import { startMongoReplSet } from '../helpers/mongoReplSet';

const origin = 'https://campus.example.test';
const secret = randomUUID();
const password = temporaryPassword();
let server: Awaited<ReturnType<typeof startMongoReplSet>>;
let departmentId: string;
let programId: string;

type Access = { cookie: string; csrfToken: string };
const params = (id: string) => ({ params: Promise.resolve({ id }) });
function request(path: string, auth?: Access, body?: object, method = body ? 'POST' : 'GET') {
  const headers = new Headers({
    origin,
    'content-type': 'application/json',
    'X-Request-Id': 'auth-test',
  });
  if (auth) {
    headers.set('cookie', auth.cookie);
    headers.set('X-CSRF-Token', auth.csrfToken);
  }
  return new Request(`${origin}/api/v1/${path}`, {
    headers,
    method,
    ...(body && { body: JSON.stringify(body) }),
  });
}

async function problem(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get('x-request-id')).toBe('auth-test');
  expect(response.headers.get('cache-control')).toBe('no-store');
  const body: unknown = await response.json();
  expect(body).toMatchObject({ error: { code, requestId: 'auth-test' } });
  return body;
}

async function readSession(response: Response) {
  expect(response.status).toBe(200);
  const header = response.headers.get('set-cookie') ?? '';
  const cookie = header.split(';')[0] ?? '';
  const token = cookie.slice('ums_session='.length);
  expect(Buffer.from(token, 'base64url')).toHaveLength(32);
  expect(
    cookie.startsWith('ums_session=') &&
      !header.includes('; Secure') &&
      header.includes('HttpOnly') &&
      header.includes('SameSite=Lax') &&
      header.includes('Path=/') &&
      header.includes('Max-Age=28800'),
  ).toBe(true);
  const text = await response.text();
  expect(text.includes(token)).toBe(false);
  const { data } = z
    .strictObject({ data: sessionData, meta: z.strictObject({ requestId: z.string() }) })
    .parse(JSON.parse(text));
  const hash = createHash('sha256').update(token).digest('hex');
  expect(data.csrfToken === createHmac('sha256', secret).update(hash).digest('hex')).toBe(true);
  const stored = await models.sessions
    .findOne({ tokenHash: hash })
    .select('+tokenHash')
    .lean()
    .orFail();
  expect(String(stored.userId)).toBe(data.user.id);
  expect(stored.expiresAt.getTime() - stored.lastSeenAt.getTime()).toBe(8 * 60 * 60 * 1000);
  expect(JSON.stringify(stored).includes(token)).toBe(false);
  return { ...data, cookie, hash };
}

async function signIn(identifier: string, pass = password) {
  return readSession(
    await login(request('auth/login', undefined, { login: identifier, password: pass })),
  );
}

beforeAll(async () => {
  server = await startMongoReplSet();
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('DEMO_MODE', 'false');
  vi.stubEnv('MONGODB_URI', server.database().uri);
  vi.stubEnv('SESSION_SECRET', secret);
  vi.stubEnv('BOOTSTRAP_ADMIN_EMAIL', '');
  vi.stubEnv('APP_ORIGIN', origin);
  await migrate(await assertDbReady());
  const dept = await models.departments.create({
    code: 'CS',
    name: 'Computer Science',
    status: 'ACTIVE',
  });
  departmentId = String(dept._id);
  const program = await models.programs.create({
    departmentId,
    code: 'BSCS',
    name: 'BS Computer Science',
    totalSemesters: 8,
    status: 'ACTIVE',
  });
  programId = String(program._id);
  const passwordHash = await hashPassword(password);
  const ids = new Map<string, string>();
  for (const [login, role] of [
    ['admin', 'ADMIN'],
    ['student', 'STUDENT'],
    ['teacher', 'TEACHER'],
    ['staff', 'STAFF'],
    ['first', 'STUDENT'],
    ['target', 'TEACHER'],
    ['expired', 'STUDENT'],
  ] as const) {
    const user = await models.users.create({
      fullName: `${login} person`,
      email: `${login}@example.test`,
      rollOrEmpId: login,
      role,
      passwordHash,
      status: 'ACTIVE',
      mustChangePassword: login === 'first',
      theme: 'SYSTEM',
      authVersion: 1,
      departmentId,
      ...(role === 'STUDENT' && { programId, semesterNo: 2 }),
    });
    ids.set(login, String(user._id));
  }
  const staffId = ids.get('staff'),
    grantedBy = ids.get('admin'),
    teacherId = ids.get('teacher');
  if (!staffId || !grantedBy || !teacherId) throw new Error('Missing staff or faculty fixture');
  await models.staffGrants.create({
    staffId,
    departmentId,
    grantedBy,
    grants: ['finance.post'],
    reason: 'Finance desk',
  });
  const term = await models.terms.create({
    code: 'SPRING-2026',
    status: 'ACTIVE',
    timezone: 'Asia/Karachi',
    startDate: '2026-01-01',
    endDate: '2026-06-30',
    policyId: (await models.policies.findOne().orFail())._id,
  });
  const course = await models.courses.create({
    departmentId,
    code: 'CS101',
    title: 'Computing',
    creditHours: 3,
    status: 'ACTIVE',
  });
  await models.offerings.create({
    departmentId,
    programId,
    courseId: course._id,
    termId: term._id,
    teacherId,
    semesterNo: 2,
    section: 'A',
    status: 'PUBLISHED',
    capacity: 10,
    occupied: 0,
    credits: 3,
  });
}, 180_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await mongoose.disconnect();
  await server.stop();
});

it.each([
  ['ADMIN@EXAMPLE.test', 'ADMIN', '/admin', 'users.manage'],
  [' teacher ', 'TEACHER', '/teacher', 'sections.assigned'],
  ['student', 'STUDENT', '/student', 'enrollment.self'],
  ['Staff', 'STAFF', '/staff', 'finance.post'],
] as const)(
  'T01: derives %s scope and safe navigation, then revokes a single session on logout',
  async (identifier, role, home, capability) => {
    const auth = await signIn(identifier);
    expect(auth.user.role).toBe(role);
    expect(destination(role, '//external.example.test')).toBe(home);
    expect(destination(role, '/admin/people?status=ACTIVE')).toBe(
      role === 'ADMIN' ? '/admin/people?status=ACTIVE' : home,
    );
    const lookup = await session(request('auth/session', auth));
    expect(z.object({ data: sessionData }).parse(await lookup.json()).data.user).toEqual(auth.user);
    const self = z
      .object({ data: profile })
      .parse(await (await me(request('me', auth))).json()).data;
    expect(self.capabilities).toContain(capability);
    expect(self.departmentId).toBe(departmentId);
    if (role !== 'ADMIN') {
      expect(self.capabilities).not.toContain('users.manage');
      await problem(await users(request('users', auth)), 403, 'FORBIDDEN');
      await problem(await create(request('users', auth, {})), 403, 'FORBIDDEN');
    }
    if (role === 'STAFF') {
      expect(self.capabilities).not.toContain('finance.draft');
      await models.staffGrants.updateOne({ staffId: auth.user.id }, { $set: { grants: [] } });
      const refreshed = await me(request('me', auth));
      expect(
        z.object({ data: profile }).parse(await refreshed.json()).data.capabilities,
      ).not.toContain('finance.post');
    }
    const out = await logout(request('auth/logout', auth, {}));
    expect(out.status).toBe(204);
    expect(await out.text()).toBe('');
    expect(out.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(await models.sessions.countDocuments({ tokenHash: auth.hash })).toBe(0);
    await problem(await me(request('me', auth)), 401, 'UNAUTHENTICATED');
  },
  15_000,
);

it('returns indistinguishable failures and rate-limits normalized login attempts', async () => {
  const attempt = (id: string) =>
    login(request('auth/login', undefined, { login: id, password: randomUUID() }));
  const wrong = await problem(await attempt('student'), 401, 'UNAUTHENTICATED');
  for (let i = 0; i < 5; i++)
    expect(
      await problem(await attempt(i % 2 ? ' Unknown ' : 'unknown'), 401, 'UNAUTHENTICATED'),
    ).toEqual(wrong);
  const limited = await attempt('UNKNOWN');
  await problem(limited, 429, 'RATE_LIMITED');
  expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
}, 30_000);

it('rejects missing, expired and authVersion-revoked sessions even before TTL cleanup', async () => {
  await problem(await session(request('auth/session')), 401, 'UNAUTHENTICATED');
  const expired = await signIn('expired');
  await models.sessions.updateOne(
    { tokenHash: expired.hash },
    { $set: { expiresAt: new Date(0) } },
  );
  await problem(await me(request('me', expired)), 401, 'UNAUTHENTICATED');
  const stale = await signIn('expired');
  await models.users.updateOne({ _id: stale.user.id }, { $inc: { authVersion: 1 } });
  await problem(await session(request('auth/session', stale)), 401, 'UNAUTHENTICATED');
  const inactive = await signIn('expired');
  await models.users.updateOne({ _id: inactive.user.id }, { $set: { status: 'SUSPENDED' } });
  await problem(await me(request('me', inactive)), 401, 'UNAUTHENTICATED');
}, 15_000);

it('checks CSRF and Origin before strict self edits and never accepts client roles', async () => {
  const auth = await signIn('student');
  const patch = (body: object) => request('me', auth, body, 'PATCH');
  for (const [header, value] of [
    ['X-CSRF-Token', ''],
    ['X-CSRF-Token', 'invalid'],
    ['origin', 'https://other.example.test'],
    ['origin', ''],
  ] as const) {
    const req = patch({ role: 'ADMIN' });
    if (value) req.headers.set(header, value);
    else req.headers.delete(header);
    await problem(await updateMe(req), 403, 'FORBIDDEN');
  }
  for (const field of [
    'role',
    'status',
    'email',
    'rollOrEmpId',
    'programId',
    'semesterNo',
    'authVersion',
  ]) {
    await problem(await updateMe(patch({ [field]: 'ADMIN' })), 422, 'VALIDATION_FAILED');
  }
  await problem(
    await login(request('auth/login', undefined, { login: 'student', password, role: 'ADMIN' })),
    422,
    'VALIDATION_FAILED',
  );
  const changed = await updateMe(
    patch({ theme: 'DARK', phone: '+92 555 0100', address: 'Campus Road' }),
  );
  expect(changed.status).toBe(200);
  expect(await changed.json()).toMatchObject({
    data: { theme: 'DARK', role: 'STUDENT', address: 'Campus Road' },
  });
  const old = patch({ theme: 'LIGHT' });
  old.headers.set('if-match', '"1"');
  await problem(await updateMe(old), 412, 'STALE_VERSION');
}, 15_000);

it('enforces first-login lock, password strength, current password and sibling revocation on both endpoints', async () => {
  const first = await signIn('first');
  const sibling = await signIn('first');
  expect(first.user.mustChangePassword).toBe(true);
  expect((await session(request('auth/session', first))).status).toBe(200);
  await problem(await csrf(request('auth/csrf', first)), 403, 'FORBIDDEN');
  const mixed = { cookie: first.cookie, csrfToken: sibling.csrfToken };
  await problem(await logout(request('auth/logout', mixed, {})), 403, 'FORBIDDEN');
  const next = temporaryPassword();
  const attempt = (currentPassword: string, newPassword: string) =>
    change(request('auth/password', first, { currentPassword, newPassword }));
  for (const invalid of [
    'Small1',
    'ShorT1🧭',
    'alllowercase9',
    'UPPERCASE9',
    'NoSymbols',
    'Ab1!'.repeat(19),
  ])
    await problem(await attempt(password, invalid), 422, 'VALIDATION_FAILED');
  await problem(await attempt(randomUUID(), next), 422, 'VALIDATION_FAILED');
  const fresh = await readSession(await attempt(password, next));
  expect(fresh.user.mustChangePassword).toBe(false);
  expect(fresh.csrfToken === first.csrfToken).toBe(false);
  for (const old of [first, sibling])
    await problem(await me(request('me', old)), 401, 'UNAUTHENTICATED');
  const refreshed = await csrf(request('auth/csrf', fresh));
  expect(refreshed.status).toBe(200);
  expect(
    z.object({ data: z.object({ csrfToken: z.string() }) }).parse(await refreshed.json()).data
      .csrfToken === fresh.csrfToken,
  ).toBe(true);
  await readSession(
    await selfReset(
      request('me/password-reset', fresh, {
        currentPassword: next,
        newPassword: temporaryPassword(),
      }),
    ),
  );
  expect(await models.sessions.countDocuments({ userId: first.user.id })).toBe(1);
  const updated = await models.users.findById(first.user.id).select('+passwordHash').orFail();
  expect(updated.authVersion).toBe(3);
  expect(updated.passwordHash.startsWith('$2b$12$')).toBe(true);
  expect(
    await models.audit.countDocuments({ entityId: first.user.id, action: 'auth.password' }),
  ).toBe(2);
}, 30_000);

it('T01: suspends immediately but cannot deactivate the last Admin or abandon a teaching assignment', async () => {
  const admin = await signIn('admin');
  const target = await signIn('target');
  const teacher = await models.users.findOne({ rollOrEmpId: 'TEACHER' }).orFail();
  const suspend = (id: string, status = 'SUSPENDED') =>
    update(request(`users/${id}`, admin, { status }, 'PATCH'), params(id));
  expect((await suspend(target.user.id)).status).toBe(200);
  await problem(await me(request('me', target)), 401, 'UNAUTHENTICATED');
  await problem(
    await login(request('auth/login', undefined, { login: 'target', password })),
    401,
    'UNAUTHENTICATED',
  );
  expect(await models.sessions.countDocuments({ userId: target.user.id })).toBe(0);
  expect(await models.users.findById(target.user.id)).toMatchObject({
    authVersion: 2,
    status: 'SUSPENDED',
  });
  await problem(await suspend(admin.user.id), 409, 'CONFLICT');
  await problem(await suspend(String(teacher._id), 'ARCHIVED'), 409, 'CONFLICT');
  await problem(await suspend('not-an-id'), 422, 'VALIDATION_FAILED');
  await problem(
    await update(request('users', admin, { role: 'STAFF' }, 'PATCH'), params(target.user.id)),
    422,
    'VALIDATION_FAILED',
  );
}, 20_000);

it('provisions normalized users, pages a safe directory and audits resets and revocations without credentials', async () => {
  const admin = await signIn('admin');
  const fields = {
    fullName: 'New Student',
    role: 'STUDENT',
    email: ' New@Example.Test ',
    rollOrEmpId: ' new-01 ',
  };
  await problem(await create(request('users', admin, fields)), 422, 'VALIDATION_FAILED');
  const input = { ...fields, programId, semesterNo: 2 };
  const response = await create(request('users', admin, input));
  expect(response.status).toBe(201);
  const envelope = z.strictObject({ data: provisioned, meta: z.object({ requestId: z.string() }) });
  const issued = envelope.parse(await response.json()).data;
  const { id } = issued.user;
  expect(issued.user).toMatchObject({
    email: 'new@example.test',
    rollOrEmpId: 'NEW-01',
    departmentId,
    mustChangePassword: true,
  });
  if (!issued.temporaryPassword) throw new Error('Missing temporary access');
  await problem(
    await create(request('users', admin, { ...input, email: 'new@example.test' })),
    409,
    'DUPLICATE',
  );
  const list = await users(
    request(
      `users?role=STUDENT&departmentId=${departmentId}&q=New&pageSize=1&sort=-email&status=ACTIVE`,
      admin,
    ),
  );
  expect(z.object({ data: directoryEntry.array() }).parse(await list.clone().json()).data).toEqual([
    issued.user,
  ]);
  expect(await list.json()).toMatchObject({ meta: { page: 1, pageSize: 1, total: 1 } });
  for (const query of ['pageSize=101', 'sort=passwordHash', 'other=bad'])
    await problem(await users(request(`users?${query}`, admin)), 422, 'VALIDATION_FAILED');
  const initial = await signIn('new-01', issued.temporaryPassword);
  const changed = await reset(request(`users/${id}/reset-password`, admin, {}), params(id));
  expect(changed.status).toBe(200);
  const replacement = envelope.parse(await changed.json()).data.temporaryPassword;
  if (!replacement) throw new Error('Missing replacement access');
  await problem(await me(request('me', initial)), 401, 'UNAUTHENTICATED');
  const current = await signIn('new-01', replacement);
  expect(current.user.mustChangePassword).toBe(true);
  const result = await revoke(request(`users/${id}/revoke-sessions`, admin, {}), params(id));
  expect(await result.json()).toMatchObject({ data: { revokedCount: 1 } });
  await problem(await session(request('auth/session', current)), 401, 'UNAUTHENTICATED');
  expect(await models.users.findById(id)).toMatchObject({
    authVersion: 3,
    mustChangePassword: true,
  });
  const history = await models.audit.find({ entityId: id }).lean();
  expect(history.map(({ action }) => action)).toEqual(
    expect.arrayContaining([
      'users.create',
      'auth.login',
      'users.reset-password',
      'users.revoke-sessions',
    ]),
  );
  const json = JSON.stringify(history);
  expect(
    [issued.temporaryPassword, replacement, current.hash, current.csrfToken, 'passwordHash'].some(
      (value) => json.includes(value),
    ),
  ).toBe(false);
}, 30_000);

it('allows only same-origin JSON login and rejects malformed transport', async () => {
  const req = request('auth/login', undefined, { login: 'student', password });
  req.headers.delete('origin');
  await problem(await login(req), 403, 'FORBIDDEN');
  const notJson = request('auth/login', undefined, {});
  notJson.headers.set('content-type', 'text/plain');
  await problem(await login(notJson), 400, 'BAD_REQUEST');
  const malformed = new Request(req.url, {
    method: 'POST',
    headers: request('auth/login').headers,
    body: '{',
  });
  await problem(await login(malformed), 400, 'BAD_REQUEST');
});

it('locks even a new Admin out of the directory until change, and protects the final Admin under concurrent writes', async () => {
  const original = await signIn('admin');
  const temporary = temporaryPassword();
  const issued = await create(
    request('users', original, {
      fullName: 'Second Admin',
      role: 'ADMIN',
      rollOrEmpId: 'ADMIN-2',
      email: 'second@example.test',
      temporaryPassword: temporary,
    }),
  );
  expect(issued.status).toBe(201);
  expect((await issued.text()).includes(temporary)).toBe(false);
  const locked = await signIn('admin-2', temporary);
  await problem(await users(request('users', locked)), 403, 'FORBIDDEN');
  expect(await (await me(request('me', locked))).json()).toMatchObject({
    data: { capabilities: ['profile.self', 'password.change'] },
  });
  const fresh = await readSession(
    await change(
      request('auth/password', locked, {
        currentPassword: temporary,
        newPassword: temporaryPassword(),
      }),
    ),
  );
  expect((await users(request('users', fresh))).status).toBe(200);
  const setStatus = (actor: Access, id: string, status: string) =>
    update(request(`users/${id}`, actor, { status }, 'PATCH'), params(id));
  const [first, second] = await Promise.all([
    setStatus(original, original.user.id, 'SUSPENDED'),
    setStatus(fresh, fresh.user.id, 'ARCHIVED'),
  ]);
  expect([first.status, second.status].sort()).toEqual([200, 409]);
  expect(await models.users.countDocuments({ role: 'ADMIN', status: 'ACTIVE' })).toBe(1);
  if (first.ok) {
    expect((await setStatus(fresh, original.user.id, 'ACTIVE')).status).toBe(200);
    expect((await setStatus(fresh, fresh.user.id, 'ARCHIVED')).status).toBe(200);
  }
  await problem(await me(request('me', fresh)), 401, 'UNAUTHENTICATED');
}, 30_000);
