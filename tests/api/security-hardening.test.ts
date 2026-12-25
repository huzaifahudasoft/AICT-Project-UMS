import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import nextConfig from '../../next.config';
import { GET as users } from '@/app/api/v1/users/route';
import { PATCH as editUser } from '@/app/api/v1/users/[id]/route';
import { GET as terms } from '@/app/api/v1/terms/route';
import { GET as calendar } from '@/app/api/v1/calendar/route';
import { GET as enrollments } from '@/app/api/v1/enrollments/route';
import { GET as attendance } from '@/app/api/v1/attendance/sections/route';
import { GET as assessments } from '@/app/api/v1/assessment-plans/route';
import { GET as results } from '@/app/api/v1/results/route';
import { GET as invoices } from '@/app/api/v1/invoices/route';
import { POST as drafts } from '@/app/api/v1/invoices/drafts/route';
import { GET as cases } from '@/app/api/v1/cases/route';
import { GET as qa } from '@/app/api/v1/qa/forms/route';
import { GET as announcements } from '@/app/api/v1/announcements/route';
import { GET as notifications } from '@/app/api/v1/notifications/route';
import { GET as reports } from '@/app/api/v1/reports/[kind]/route';
import { GET as audit } from '@/app/api/v1/audit/route';
import { GET as settings, PATCH as patchSettings } from '@/app/api/v1/settings/route';
import { GET as policies } from '@/app/api/v1/policies/route';
import { parseEnv } from '@/lib/config/env';
import { setSessionCookie } from '@/lib/auth/session';
import { destination } from '@/modules/auth/policy';
import { demoApi } from '../helpers/demoApi';

const request = demoApi('security-hardening');
const reportContext = { params: Promise.resolve({ kind: 'enrollment' }) };
const idContext = (id: string) => ({ params: Promise.resolve({ id }) });

it('requires authentication for representative routes across every domain', async () => {
  const routes = [
    ['users', users],
    ['terms', terms],
    ['calendar', calendar],
    ['enrollments', enrollments],
    ['attendance/sections', attendance],
    ['assessment-plans', assessments],
    ['results', results],
    ['invoices', invoices],
    ['cases', cases],
    ['qa/forms', qa],
    ['announcements', announcements],
    ['notifications', notifications],
    ['audit', audit],
    ['settings', settings],
    ['policies', policies],
  ] as const;
  for (const [path, get] of routes) {
    const response = await get(await request(path, ''));
    expect(response.status, path).toBe(401);
    expect(JSON.stringify(await response.json())).not.toMatch(/stack|mongodb|password|secret/i);
  }
  expect((await reports(await request('reports/enrollment', ''), reportContext)).status).toBe(401);
});

it('rejects CSRF, malformed inputs, and cross-role access without leaking internals', async () => {
  const noCsrf = await request('settings', 'admin', { method: 'PATCH', body: { branding: 'X' } });
  noCsrf.headers.delete('x-csrf-token');
  expect((await patchSettings(noCsrf)).status).toBe(403);
  const noOrigin = await request('settings', 'admin', { method: 'PATCH', body: { branding: 'X' } });
  noOrigin.headers.set('origin', 'https://attacker.example');
  expect((await patchSettings(noOrigin)).status).toBe(403);
  const invalid = await request('users/not-an-id', 'admin', {
    method: 'PATCH',
    body: { fullName: 'Name' },
  });
  const invalidResponse = await editUser(invalid, idContext('not-an-id'));
  expect(invalidResponse.status).toBe(422);
  expect(JSON.stringify(await invalidResponse.json())).not.toMatch(
    /stack|mongodb|passwordHash|secret/i,
  );
  const unknown = await patchSettings(
    await request('settings', 'admin', { method: 'PATCH', body: { script: 'secret-data' } }),
  );
  expect(unknown.status).toBe(422);
  expect(JSON.stringify(await unknown.json())).not.toContain('secret-data');
  const valid = await request('settings', 'admin', { method: 'PATCH', body: { branding: 'X' } });
  const malformed = new Request(valid.url, { method: 'PATCH', headers: valid.headers, body: '{' });
  expect((await patchSettings(malformed)).status).toBe(400);
  for (const role of ['student01', 'staff.registrar', 'teacher.ali']) {
    expect((await audit(await request('audit', role))).status).toBe(403);
  }
  expect(
    (await reports(await request('reports/enrollment', 'student01'), reportContext)).status,
  ).toBe(403);
  expect(
    (
      await patchSettings(
        await request('settings', 'student01', { method: 'PATCH', body: { branding: 'X' } }),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await drafts(
        await request('invoices/drafts', 'student01', {
          body: { studentId: '000000000000000000000001', termId: '000000000000000000000001' },
        }),
      )
    ).status,
  ).toBe(403);
  for (const [path, get] of [
    ['attendance/sections', attendance],
    ['results', results],
    ['qa/forms', qa],
  ] as const)
    expect((await get(await request(path, 'staff.registrar'))).status).toBe(403);
  expect((await invoices(await request('invoices', 'teacher.ali'))).status).toBe(403);
  expect((await cases(await request('cases', 'teacher.ali'))).status).toBe(403);
});

it('configures defensive headers, secure cookies, production demo rejection and safe destinations', async () => {
  const rules = await nextConfig.headers?.();
  const headers = new Map(
    rules?.flatMap((rule) =>
      rule.headers.map((header) => [header.key.toLowerCase(), header.value]),
    ),
  );
  expect(headers.get('x-content-type-options')).toBe('nosniff');
  expect(headers.get('x-frame-options')).toBe('DENY');
  expect(headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  expect(headers.get('permissions-policy')).toContain('camera=()');
  expect(headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  const cookie = setSessionCookie(new Response(), {
    token: 'test',
    expiresAt: new Date(Date.now() + 1000),
  }).headers.get('set-cookie');
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('SameSite=Lax');
  expect(() =>
    parseEnv({
      APP_ENV: 'production',
      DEMO_MODE: 'true',
      APP_ORIGIN: 'https://campus.example.test',
      MONGODB_URI: 'mongodb://localhost/campus',
      SESSION_SECRET: randomUUID(),
      BOOTSTRAP_ADMIN_EMAIL: 'admin@example.test',
    }),
  ).toThrow(/DEMO_MODE/);
  for (const path of [
    'https://example.test/admin',
    '//example.test/admin',
    'javascript:alert(1)',
    '/\\example.test/admin',
    '/\t/example.test/admin',
  ])
    expect(destination('ADMIN', path)).toBe('/admin');
});
