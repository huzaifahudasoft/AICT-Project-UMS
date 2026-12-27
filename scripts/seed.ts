import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { Types, type mongo } from 'mongoose';
import { z } from 'zod';
import { hashPassword } from '@/lib/auth/password';
import { lockIdentity } from '@/modules/auth/repo';
import type { ServerEnv } from '@/lib/config/env';
import { demoAccounts, demoPassword, seedDemo, type Account } from '@/lib/db/demo';
import { policyKey } from '@/lib/db/migrations/002_init_counters_and_defaults';
import { models } from '@/lib/db/modelRegistry';
import { insertOnly, OperatorError, runCommand } from '@/lib/db/operations';
import { withTransaction } from '@/lib/db/transaction';
import { defaultSettings } from '@/modules/catalog/schema';
import { migrate, type RenewLease } from './migrate';
import { verifyData } from './verify';

const accessFile = (env: ServerEnv) =>
  env.APP_ENV === 'test' ? '.secrets/test-access.json' : '.secrets/demo-access.json';

function savePrivateAccess(file: string, entries: Record<string, string>) {
  mkdirSync('.secrets', { recursive: true, mode: 0o700 });
  const temp = `${file}.${randomUUID()}`;
  writeFileSync(temp, JSON.stringify(entries, null, 2), {
    flag: 'wx',
    mode: 0o600,
  });
  renameSync(temp, file);
}

async function prepareAccounts(env: ServerEnv) {
  const currentAdmin = await models.users
    .findOne({ role: 'ADMIN' }, '_id')
    .sort({ createdAt: 1 })
    .lean();
  const adminId = currentAdmin?._id ?? new Types.ObjectId();
  const candidates: Account[] = env.DEMO_MODE ? demoAccounts() : [];
  const email = env.APP_ENV === 'production' ? env.BOOTSTRAP_ADMIN_EMAIL : 'admin@example.test';
  if (!email) throw new OperatorError('Configure the initial administrator email.');
  if (!currentAdmin) {
    candidates.push({
      _id: adminId,
      email,
      role: 'ADMIN',
      fullName: 'Campus Administrator',
      rollOrEmpId: 'ADMIN-001',
      mustChangePassword: !env.DEMO_MODE,
    });
  }
  const found = await models.users.distinct('_id', {
    _id: { $in: candidates.map(({ _id }) => _id) },
  });
  const existing = new Set(found.map(String));
  const missing = candidates.filter((user) => !existing.has(String(user._id)));
  const file = env.APP_ENV !== 'production' && missing.length ? accessFile(env) : undefined;
  const passwords: Record<string, string> =
    file && existsSync(file)
      ? z.record(z.email(), z.string().min(1)).parse(JSON.parse(readFileSync(file, 'utf8')))
      : {};
  const initialPassword = demoPassword(env);
  const accounts = await Promise.all(
    missing.map(async (profile) => {
      const password = initialPassword ?? randomBytes(24).toString('base64url');
      passwords[profile.email] = password;
      return {
        ...profile,
        passwordHash: await hashPassword(password),
        status: 'ACTIVE',
        theme: 'SYSTEM',
        authVersion: 1,
      };
    }),
  );
  if (file) savePrivateAccess(file, passwords);
  return {
    accounts,
    adminId,
    initialSecret: env.APP_ENV === 'production' ? passwords[email] : undefined,
  };
}

export async function seed(db: mongo.Db, env: ServerEnv, renew: RenewLease) {
  if (env.DEMO_MODE && env.APP_ENV === 'production')
    throw new OperatorError('Demo data is disabled in production.');
  const { accounts, adminId: preparedAdminId, initialSecret } = await prepareAccounts(env);
  const createdAdmin = await withTransaction(async (session) => {
    await renew(session);
    await lockIdentity(null, session);
    const currentAdmin = await models.users
      .findOne({ role: 'ADMIN' }, '_id', { session })
      .sort({ createdAt: 1 })
      .lean();
    const adminId = currentAdmin?._id ?? preparedAdminId;
    let created = false;
    for (const account of accounts) {
      if (account.role === 'ADMIN' && currentAdmin) continue;
      const inserted = await insertOnly(db, session, 'users', { _id: account._id }, account);
      if (account.role === 'ADMIN') created = inserted;
    }
    for (const [key, value] of Object.entries(defaultSettings)) {
      await insertOnly(db, session, 'settings', { key }, { key, value, changedBy: adminId });
    }
    if (env.DEMO_MODE) {
      const policy = await models.policies.findOne(policyKey, '_id', { session }).lean().orFail();
      await seedDemo(db, session, adminId, policy._id);
    }
    await verifyData(db, session);
    return created;
  });
  if (createdAdmin && initialSecret)
    process.stdout.write(`Initial Admin one-time password: ${initialSecret}\n`);
}

export function printAccess(env: ServerEnv) {
  console.log(`UMS: ${env.APP_ORIGIN}`);
  if (env.APP_ENV === 'production') return;
  const file = accessFile(env);
  console.log(
    existsSync(file)
      ? `Private sign-in instructions: open ${file} on the private volume (docker compose exec web cat /app/${file}). Do not share this file.`
      : 'Credentials were not reset. Recover the private volume or contact the administrator.',
  );
}

await runCommand(import.meta, async (db, env) => {
  if (!env.DEMO_MODE) throw new OperatorError('db:seed requires DEMO_MODE=true in local or test.');
  await migrate(db, (renew) => seed(db, env, renew));
  printAccess(env);
});
