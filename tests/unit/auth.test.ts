import { randomUUID } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { limitLogin, LoginLimit } from '@/lib/auth/rateLimit';
import { newSession, setSessionCookie } from '@/lib/auth/session';
import { destination } from '@/modules/auth/policy';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it('uses Secure when issuing and clearing production cookies', () => {
  vi.stubEnv('APP_ENV', 'production');
  vi.stubEnv('APP_ORIGIN', 'https://campus.example.test');
  vi.stubEnv('MONGODB_URI', 'mongodb://example.test/campus');
  vi.stubEnv('DEMO_MODE', 'false');
  vi.stubEnv('SESSION_SECRET', randomUUID());
  vi.stubEnv('BOOTSTRAP_ADMIN_EMAIL', 'admin@example.test');
  for (const session of [newSession(), undefined]) {
    const header = setSessionCookie(new Response(), session).headers.get('set-cookie');
    expect(header?.includes('; Secure')).toBe(true);
  }
});

it('limits a busy IP independently of login, then resets the window', () => {
  vi.useFakeTimers();
  const ip = new Headers({ 'x-forwarded-for': '192.0.2.1' });
  for (let i = 0; i < 40; i++) limitLogin(ip, randomUUID());
  expect(() => limitLogin(ip, 'test')).toThrow(LoginLimit);
  expect(() => limitLogin(new Headers({ 'x-real-ip': '192.0.2.2' }), 'test')).not.toThrow();
  vi.advanceTimersByTime(60_000);
  expect(() => limitLogin(ip, 'test')).not.toThrow();
});

it('restores only implemented, authorized, same-site portal paths', () => {
  for (const path of [
    'https://example.test/admin',
    '//example.test/admin',
    '/\\example.test/admin',
    '/teacher',
    '/login',
    '/admin/unknown',
  ]) {
    expect(destination('ADMIN', path)).toBe('/admin');
  }
  expect(destination('ADMIN', '/admin/people?role=STAFF')).toBe('/admin/people?role=STAFF');
  expect(destination('STUDENT', '/admin/people')).toBe('/student');
});
