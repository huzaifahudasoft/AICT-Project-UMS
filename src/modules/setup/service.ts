import 'server-only';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { getEnv } from '@/lib/config/env';
import { hashPassword } from '@/lib/auth/password';
import { assertDbReady } from '@/lib/db/connection';
import { models } from '@/lib/db/modelRegistry';
import { AppError } from '@/lib/http/errors';
import { audit, identityWrite } from '@/modules/auth/repo';
import type { SetupInput } from './dto';

function configuredSecret() {
  const env = getEnv();
  return env.APP_ENV === 'production' && env.ADMIN_SETUP_SECRET?.trim()
    ? env.ADMIN_SETUP_SECRET
    : null;
}
export async function setupAvailable() {
  if (!configuredSecret()) return false;
  await assertDbReady();
  return !(await models.users.exists({ role: 'ADMIN' }));
}
export function matchesSecret(submitted: string, expected: string) {
  const hash = (value: string) => createHash('sha256').update(value, 'utf8').digest();
  return timingSafeEqual(hash(submitted), hash(expected));
}
export async function createInitialAdmin(input: SetupInput, requestId: string) {
  const expected = configuredSecret();
  if (!expected || !(await setupAvailable())) throw new AppError('NOT_FOUND');
  if (!matchesSecret(input.setupSecret, expected)) throw new AppError('FORBIDDEN');
  const passwordHash = await hashPassword(input.password);
  await identityWrite(null, async (session) => {
    if (await models.users.exists({ role: 'ADMIN' }).session(session))
      throw new AppError('CONFLICT');
    const user = await new models.users({
      fullName: input.fullName,
      email: input.email,
      rollOrEmpId: `SETUP-${randomBytes(12).toString('hex').toUpperCase()}`,
      role: 'ADMIN',
      passwordHash,
      status: 'ACTIVE',
      mustChangePassword: false,
      theme: 'SYSTEM',
      authVersion: 1,
    }).save({ session });
    await audit(session, user._id, 'users.setup', user._id, requestId, { role: 'ADMIN' });
  });
}
