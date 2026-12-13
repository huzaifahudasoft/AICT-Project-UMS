import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { Role } from './index';
import { csrfToken, sessionCookie } from './session';
import { homes } from '@/modules/auth/policy';
import { resolveSession, scope, type Principal } from '@/modules/auth/service';
import { portalInfo } from '@/modules/reports/service';
import { ownProfile } from '@/modules/users/service';

export async function portalData(actor: Principal) {
  return {
    initial: ownProfile(actor),
    info: await portalInfo(actor),
    csrfToken: csrfToken(actor.tokenHash),
    expiresAt: actor.expiresAt.getTime(),
  };
}

export async function pageIdentity() {
  const jar = await cookies();
  return resolveSession(jar.get(sessionCookie)?.value);
}

export async function requirePage(path: string, role?: Role) {
  const identity = await pageIdentity();
  const next = encodeURIComponent(path);
  if (!identity) redirect(`/login?next=${next}`);
  if (identity.user.mustChangePassword && path !== '/change-password')
    redirect(`/change-password?next=${next}`);
  if (role && identity.user.role !== role) redirect(homes[identity.user.role]);
  return scope(identity);
}

export async function preferredTheme() {
  const saved = (await cookies()).get('ums_theme')?.value;
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}
