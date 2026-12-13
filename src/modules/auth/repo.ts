import 'server-only';
import mongoose, { type ClientSession, type InferSchemaType } from 'mongoose';
import type { DocumentId } from '@/lib/db';
import { connectDb } from '@/lib/db/connection';
import { models } from '@/lib/db/modelRegistry';
import { withTransaction } from '@/lib/db/transaction';
import { AppError } from '@/lib/http/errors';
import type { userSchema } from '@/modules/users/schema';
import { normalizeLogin } from './dto';

export type Account = Omit<InferSchemaType<typeof userSchema>, 'passwordHash'> & {
  _id: DocumentId;
};
export type Identity = { user: Account; tokenHash: string; expiresAt: Date };

export async function findLogin(login: string) {
  await connectDb();
  const value = normalizeLogin(login);
  const lookup = value.includes('@') ? { email: value } : { rollOrEmpId: value };
  return models.users.findOne(lookup, '_id status authVersion +passwordHash').lean();
}

export function credential(user: Account) {
  return models.users
    .findOne({ _id: user._id, authVersion: user.authVersion, status: 'ACTIVE' })
    .select('+passwordHash')
    .lean();
}

export function activeAccount(id: DocumentId, authVersion: number, session: ClientSession | null) {
  return models.users.findOne({ _id: id, authVersion, status: 'ACTIVE' }).session(session).lean();
}

export async function lookup(tokenHash: string): Promise<Identity | null> {
  await connectDb();
  const now = mongoose.now();
  const entry = await models.sessions.findOne({ tokenHash, expiresAt: { $gt: now } }).lean();
  if (!entry) return null;
  const user = await activeAccount(entry.userId, entry.authVersion, null);
  if (!user || entry.expiresAt.getTime() <= Date.now()) return null;
  if (now.getTime() - entry.lastSeenAt.getTime() >= 300_000) {
    await models.sessions.updateOne(
      { _id: entry._id },
      { $set: { lastSeenAt: now }, $inc: { version: 1 } },
    );
  }
  return { user, tokenHash, expiresAt: entry.expiresAt };
}

export async function grantsFor(user: Account) {
  if (user.role !== 'STAFF' || !user.departmentId) return [];
  const row = await models.staffGrants
    .findOne({ staffId: user._id, departmentId: user.departmentId }, 'grants')
    .lean();
  return row?.grants ?? [];
}

// Coordinate issuance, revocation and the last-Admin check to avoid snapshot write skew.
export async function lockIdentity(actor: Identity | null, session: ClientSession) {
  await models.locks.updateOne(
    { key: 'identity' },
    { $inc: { serial: 1 } },
    { upsert: true, session },
  );
  if (actor) {
    const { user, tokenHash } = actor;
    const current = await models.sessions
      .exists({
        tokenHash,
        userId: user._id,
        authVersion: user.authVersion,
        expiresAt: { $gt: mongoose.now() },
      })
      .session(session);
    if (!current || !(await activeAccount(user._id, user.authVersion, session)))
      throw new AppError('UNAUTHENTICATED');
  }
}

export function identityWrite<T>(
  actor: Identity | null,
  write: (session: ClientSession) => Promise<T>,
) {
  return withTransaction(async (session) => {
    await lockIdentity(actor, session);
    return write(session);
  });
}

export function audit(
  session: ClientSession,
  actorId: DocumentId,
  action: string,
  entityId: DocumentId,
  requestId: string,
  sanitizedDiff: Record<string, unknown> = {},
) {
  return new models.audit({
    actorId,
    action,
    entity: 'users',
    entityId,
    requestId,
    sanitizedDiff,
  }).save({ session });
}

export function saveSession(
  session: ClientSession,
  user: Account,
  hash: string,
  expiresAt: Date,
  lastSeenAt: Date,
) {
  return new models.sessions({
    userId: user._id,
    authVersion: user.authVersion,
    tokenHash: hash,
    expiresAt,
    lastSeenAt,
  }).save({ session });
}

export function removeSession(session: ClientSession, tokenHash: string) {
  return models.sessions.deleteOne({ tokenHash }, { session });
}

export function revokeAll(session: ClientSession, userId: DocumentId) {
  return models.sessions.deleteMany({ userId }, { session });
}

export function changeCredential(session: ClientSession, user: Account, passwordHash: string) {
  return models.users
    .findOneAndUpdate(
      { _id: user._id, authVersion: user.authVersion, status: 'ACTIVE' },
      { $set: { passwordHash, mustChangePassword: false }, $inc: { authVersion: 1, version: 1 } },
      { session, returnDocument: 'after', runValidators: true },
    )
    .lean();
}
