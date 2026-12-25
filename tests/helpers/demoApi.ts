import { randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, expect, vi } from 'vitest';
import { z } from 'zod';
import { POST as login } from '@/app/api/v1/auth/login/route';
import { hashPassword, temporaryPassword } from '@/lib/auth/password';
import { assertDbReady } from '@/lib/db/connection';
import { demoAccounts, seedDemo } from '@/lib/db/demo';
import { models } from '@/lib/db/modelRegistry';
import { withTransaction } from '@/lib/db/transaction';
import { sessionData } from '@/modules/auth/dto';
import { migrate } from '../../scripts/migrate';
import { startMongoReplSet } from './mongoReplSet';

type Options = { fresh?: boolean; body?: object; method?: string; version?: number };
export function demoApi(requestId: string) {
  const origin = 'https://campus.example.test';
  const password = temporaryPassword();
  let server: Awaited<ReturnType<typeof startMongoReplSet>>;
  const sessions = new Map<string, { cookie: string; csrfToken: string }>();

  beforeAll(async () => {
    server = await startMongoReplSet();
    vi.stubEnv('APP_ENV', 'test');
    vi.stubEnv('APP_ORIGIN', origin);
    vi.stubEnv('MONGODB_URI', server.database().uri);
    vi.stubEnv('SESSION_SECRET', randomUUID());
    vi.stubEnv('DEMO_MODE', 'false');
    const db = await assertDbReady();
    await migrate(db);
    const passwordHash = await hashPassword(password);
    const admin = new Types.ObjectId();
    const accounts = [
      ...demoAccounts(),
      {
        _id: admin,
        role: 'ADMIN',
        email: 'admin@example.test',
        fullName: 'Admin',
        rollOrEmpId: 'ADMIN',
        mustChangePassword: false,
      },
    ];
    await models.users.insertMany(
      accounts.map((row) => ({
        ...row,
        passwordHash,
        status: 'ACTIVE',
        theme: 'SYSTEM',
        authVersion: 1,
      })),
    );
    const policy = await models.policies.findOne().orFail();
    await withTransaction((session) => seedDemo(db, session, admin, policy._id));
  }, 180_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    await mongoose.disconnect();
    await server.stop();
  });

  return async function request(
    path: string,
    user: string,
    { body, method = body ? 'POST' : 'GET', version, fresh }: Options = {},
  ) {
    if (user && (fresh || !sessions.has(user))) {
      const result = await login(
        new Request(`${origin}/api/v1/auth/login`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ login: `${user}@example.test`, password }),
        }),
      );
      expect(result.status).toBe(200);
      const { data } = z.object({ data: sessionData }).parse(await result.json());
      const cookie = result.headers.get('set-cookie')?.split(';')[0] ?? '';
      sessions.set(user, { cookie, csrfToken: data.csrfToken });
    }
    const session = sessions.get(user);
    const headers = new Headers({
      origin,
      'x-request-id': requestId,
      'content-type': 'application/json',
    });
    if (session) {
      headers.set('cookie', session.cookie);
      if (method !== 'GET') headers.set('x-csrf-token', session.csrfToken);
    }
    if (version !== undefined) headers.set('if-match', `"${String(version)}"`);
    return new Request(`${origin}/api/v1/${path}`, {
      headers,
      method,
      ...(body && { body: JSON.stringify(body) }),
    });
  };
}
