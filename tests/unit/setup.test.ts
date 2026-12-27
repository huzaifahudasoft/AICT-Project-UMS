import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  env: { APP_ENV: 'production', ADMIN_SETUP_SECRET: 'example-test-secret' },
  admin: false,
  inserted: [] as Record<string, unknown>[],
  hash: vi.fn(() => Promise.resolve('bcrypt-hash')),
  audit: vi.fn(() => Promise.resolve()),
  beforeTransaction: undefined as (() => void) | undefined,
}));
vi.mock('@/lib/config/env', () => ({ getEnv: () => state.env }));
vi.mock('@/lib/auth/password', () => ({ hashPassword: state.hash }));
vi.mock('@/lib/db/connection', () => ({ assertDbReady: () => Promise.resolve({}) }));
vi.mock('@/modules/auth/repo', () => ({
  audit: state.audit,
  identityWrite: async (_actor: unknown, callback: (session: object) => Promise<void>) => {
    state.beforeTransaction?.();
    await callback({});
  },
}));
vi.mock('@/lib/db/modelRegistry', () => {
  class User {
    static exists() {
      const value = state.admin ? { _id: 'existing' } : null;
      return Object.assign(Promise.resolve(value), { session: () => Promise.resolve(value) });
    }
    constructor(private readonly data: Record<string, unknown>) {}
    save() {
      state.inserted.push(this.data);
      state.admin = true;
      return Promise.resolve({ _id: 'created' });
    }
  }
  return { models: { users: User } };
});

import { createInitialAdmin, matchesSecret, setupAvailable } from '@/modules/setup/service';
import { setupInput } from '@/modules/setup/dto';

const input = {
  setupSecret: 'example-test-secret',
  fullName: '  ',
  email: ' ADMIN@EXAMPLE.TEST ',
  password: 'Example1!',
  confirmPassword: 'Example1!',
};
beforeEach(() => {
  state.env = { APP_ENV: 'production', ADMIN_SETUP_SECRET: 'example-test-secret' };
  state.admin = false;
  state.inserted = [];
  state.beforeTransaction = undefined;
  state.hash.mockClear();
  state.audit.mockClear();
});

describe('initial administrator setup', () => {
  it('is available only in production with a configured secret and no admin', async () => {
    expect(await setupAvailable()).toBe(true);
    state.env.APP_ENV = 'local';
    expect(await setupAvailable()).toBe(false);
    state.env.APP_ENV = 'production';
    state.env.ADMIN_SETUP_SECRET = '  ';
    expect(await setupAvailable()).toBe(false);
    state.env.ADMIN_SETUP_SECRET = '';
    expect(await setupAvailable()).toBe(false);
    state.env.ADMIN_SETUP_SECRET = 'example-test-secret';
    state.admin = true;
    expect(await setupAvailable()).toBe(false);
  });
  it('validates existing password and email rules and normalizes the name', () => {
    const parsed = setupInput.parse(input);
    expect(parsed).toMatchObject({ fullName: 'Campus Administrator', email: 'admin@example.test' });
    expect(setupInput.safeParse({ ...input, email: 'bad' }).success).toBe(false);
    expect(
      setupInput.safeParse({ ...input, password: 'weak', confirmPassword: 'weak' }).success,
    ).toBe(false);
    expect(setupInput.safeParse({ ...input, confirmPassword: 'different' }).success).toBe(false);
    expect(matchesSecret('wrong', input.setupSecret)).toBe(false);
    expect(matchesSecret(input.setupSecret, input.setupSecret)).toBe(true);
  });
  it('rejects a bad secret and rechecks the admin under the identity lock', async () => {
    await expect(
      createInitialAdmin(setupInput.parse({ ...input, setupSecret: 'wrong' }), 'request'),
    ).rejects.toMatchObject({ status: 403 });
    expect(state.hash).not.toHaveBeenCalled();
    state.beforeTransaction = () => {
      state.admin = true;
    };
    await expect(createInitialAdmin(setupInput.parse(input), 'request')).rejects.toMatchObject({
      status: 409,
    });
    expect(state.inserted).toHaveLength(0);
  });
  it('creates an active admin with a hashed password and records a sanitized audit', async () => {
    await createInitialAdmin(setupInput.parse(input), 'request');
    expect(state.hash).toHaveBeenCalledWith(input.password);
    expect(state.inserted).toHaveLength(1);
    expect(state.inserted[0]).toMatchObject({
      fullName: 'Campus Administrator',
      email: 'admin@example.test',
      role: 'ADMIN',
      status: 'ACTIVE',
      passwordHash: 'bcrypt-hash',
      mustChangePassword: false,
      authVersion: 1,
      theme: 'SYSTEM',
    });
    expect(JSON.stringify(state.inserted)).not.toContain(input.password);
    expect(JSON.stringify(state.inserted)).not.toContain(input.setupSecret);
    expect(state.audit).toHaveBeenCalledOnce();
    expect(JSON.stringify(state.audit.mock.calls)).not.toContain(input.password);
    expect(JSON.stringify(state.audit.mock.calls)).not.toContain(input.setupSecret);
  });
});
