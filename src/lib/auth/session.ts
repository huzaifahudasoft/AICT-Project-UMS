import 'server-only';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getEnv } from '@/lib/config/env';
import { AppError } from '@/lib/http/errors';

export const sessionCookie = 'ums_session';
const maxAge = 8 * 60 * 60;

export function cookieToken(headers: Headers) {
  return headers
    .get('cookie')
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${sessionCookie}=`))
    ?.slice(sessionCookie.length + 1);
}

export function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function csrfToken(hash: string) {
  return createHmac('sha256', getEnv().SESSION_SECRET).update(hash).digest('hex');
}

export function newSession() {
  const token = randomBytes(32).toString('base64url');
  const lastSeenAt = new Date();
  return {
    token,
    tokenHash: tokenHash(token),
    lastSeenAt,
    expiresAt: new Date(lastSeenAt.getTime() + maxAge * 1000),
  };
}

export function setSessionCookie(response: Response, session?: { token: string; expiresAt: Date }) {
  const expires = session?.expiresAt ?? new Date(0);
  const secure = getEnv().APP_ENV === 'production' ? '; Secure' : '';
  response.headers.set(
    'Set-Cookie',
    `${sessionCookie}=${session?.token ?? ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${session ? String(maxAge) : '0'}; Expires=${expires.toUTCString()}${secure}`,
  );
  return response;
}

export function requireOrigin(headers: Headers) {
  if (headers.get('origin') !== getEnv().APP_ORIGIN) throw new AppError('FORBIDDEN');
}

export function requireCsrf(headers: Headers, hash: string) {
  requireOrigin(headers);
  const supplied = Buffer.from(headers.get('X-CSRF-Token') ?? '');
  const expected = Buffer.from(csrfToken(hash));
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected))
    throw new AppError('FORBIDDEN');
}
