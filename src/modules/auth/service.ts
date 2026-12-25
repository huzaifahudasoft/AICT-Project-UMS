import 'server-only';
import type { ClientSession } from 'mongoose';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import { csrfToken, newSession, tokenHash } from '@/lib/auth/session';
import { AppError } from '@/lib/http/errors';
import { liveGrants } from '@/modules/staff/repo';
import type { ChangePassword, SignIn, ViewerDto } from './dto';
import { capabilities } from './policy';
import * as repo from './repo';

export function viewerDto(user: repo.Account): ViewerDto {
  const { _id, fullName, role, theme, mustChangePassword } = user;
  return { id: String(_id), fullName, role, theme, mustChangePassword };
}

export function sessionDto(identity: repo.Identity) {
  return { user: viewerDto(identity.user), csrfToken: csrfToken(identity.tokenHash) };
}

export async function resolveSession(token: string | undefined) {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return repo.lookup(tokenHash(token));
}

export async function scope(identity: repo.Identity) {
  const { user } = identity;
  const staff = await liveGrants(user);
  return {
    ...identity,
    staff,
    departmentId: user.departmentId?.toString() ?? null,
    capabilities: capabilities(user.role, user.mustChangePassword, staff?.grants ?? []),
  };
}
export type Principal = Awaited<ReturnType<typeof scope>>;

async function issue(session: ClientSession, user: repo.Account) {
  const { token, tokenHash, expiresAt, lastSeenAt } = newSession();
  await repo.saveSession(session, user, tokenHash, expiresAt, lastSeenAt);
  return { cookie: { token, expiresAt }, data: sessionDto({ user, tokenHash, expiresAt }) };
}

export async function login({ login, password }: SignIn, requestId: string) {
  const record = await repo.findLogin(login);
  const valid = await verifyPassword(password, record?.passwordHash);
  if (!valid || record?.status !== 'ACTIVE') throw new AppError('UNAUTHENTICATED');
  return repo.identityWrite(null, async (session) => {
    const user = await repo.activeAccount(record._id, record.authVersion, session);
    if (!user) throw new AppError('UNAUTHENTICATED');
    await repo.audit(session, user._id, 'auth.login', user._id, requestId);
    return issue(session, user);
  });
}

export function logout(actor: Principal, requestId: string) {
  return repo.identityWrite(actor, async (session) => {
    await repo.removeSession(session, actor.tokenHash);
    await repo.audit(session, actor.user._id, 'auth.logout', actor.user._id, requestId);
  });
}

export async function replacePassword(actor: Principal, input: ChangePassword, requestId: string) {
  const credential = await repo.credential(actor.user);
  if (!credential) throw new AppError('UNAUTHENTICATED');
  if (!(await verifyPassword(input.currentPassword, credential.passwordHash))) {
    throw new AppError('VALIDATION_FAILED', undefined, {
      currentPassword: 'Check your current password.',
    });
  }
  const hash = await hashPassword(input.newPassword);
  return repo.identityWrite(actor, async (session) => {
    const updated = await repo.changeCredential(session, actor.user, hash);
    if (!updated) throw new AppError('UNAUTHENTICATED');
    await repo.revokeAll(session, updated._id);
    await repo.audit(session, updated._id, 'auth.password', updated._id, requestId);
    return issue(session, updated);
  });
}
