import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { AppError } from '@/lib/http/errors';

const mock = vi.hoisted(() => ({
  available: vi.fn(() => Promise.resolve(true)),
  create: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/modules/setup/service', () => ({
  setupAvailable: mock.available,
  createInitialAdmin: mock.create,
}));
import { POST } from '@/app/api/setup/admin/route';

const origin = 'https://campus.example.test';
const body = {
  setupSecret: 'example-secret',
  fullName: 'Admin',
  email: 'ADMIN@example.test',
  password: 'Example1!',
  confirmPassword: 'Example1!',
};
function request(overrides: { origin?: string; type?: string; body?: object } = {}) {
  return new Request(`${origin}/api/setup/admin`, {
    method: 'POST',
    headers: {
      origin: overrides.origin ?? origin,
      'content-type': overrides.type ?? 'application/json',
    },
    body: JSON.stringify(overrides.body ?? body),
  });
}
beforeAll(() => {
  vi.stubEnv('APP_ENV', 'production');
  vi.stubEnv('DEMO_MODE', 'false');
  vi.stubEnv('APP_ORIGIN', origin);
  vi.stubEnv('SESSION_SECRET', 'x'.repeat(32));
  vi.stubEnv('MONGODB_URI', 'mongodb://localhost/test?replicaSet=rs0');
  vi.stubEnv('BOOTSTRAP_ADMIN_EMAIL', 'admin@example.test');
});
beforeEach(() => {
  mock.available.mockReset().mockResolvedValue(true);
  mock.create.mockReset().mockResolvedValue(undefined);
});

it('hides the endpoint when unavailable and enforces origin and JSON', async () => {
  mock.available.mockResolvedValueOnce(false);
  expect((await POST(request())).status).toBe(404);
  expect((await POST(request({ origin: 'https://elsewhere.example.test' }))).status).toBe(403);
  expect((await POST(request({ type: 'text/plain' }))).status).toBe(400);
  expect(mock.create).not.toHaveBeenCalled();
});
it('validates input, returns generic errors, and does not expose secrets', async () => {
  expect((await POST(request({ body: { ...body, password: 'weak' } }))).status).toBe(422);
  mock.create.mockRejectedValueOnce(new AppError('FORBIDDEN'));
  const denied = await POST(request());
  expect(denied.status).toBe(403);
  expect(await denied.text()).not.toContain(body.setupSecret);
  mock.create.mockRejectedValueOnce(new AppError('CONFLICT'));
  expect((await POST(request())).status).toBe(409);
  const success = await POST(request());
  expect(success.status).toBe(201);
  const text = await success.text();
  expect(text).not.toContain(body.password);
  expect(text).not.toContain(body.setupSecret);
  expect(mock.create).toHaveBeenLastCalledWith(
    expect.objectContaining({ email: 'admin@example.test' }),
    expect.any(String),
  );
});
