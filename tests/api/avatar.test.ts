import { expect, it } from 'vitest';
import { GET, PUT, DELETE } from '@/app/api/v1/me/avatar/route';
import { demoApi } from '../helpers/demoApi';

const request = demoApi('avatar-test');
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2]);
async function image(
  user: string,
  method: 'GET' | 'PUT' | 'DELETE',
  bytes?: Uint8Array,
  type = 'image/png',
  csrf = true,
) {
  const base = await request('me/avatar', user, {
    method,
    ...(method !== 'GET' ? { body: {} } : {}),
  });
  const headers = new Headers(base.headers);
  headers.set('content-type', type);
  if (!csrf) headers.delete('x-csrf-token');
  return new Request(base.url, {
    method,
    headers,
    ...(bytes ? { body: Uint8Array.from(bytes) } : {}),
  });
}

it('enforces CSRF, image signatures and size limits and isolates each student avatar', async () => {
  expect((await GET(new Request('https://campus.example.test/api/v1/me/avatar'))).status).toBe(401);
  expect((await PUT(await image('student01', 'PUT', png, 'image/png', false))).status).toBe(403);
  expect((await PUT(await image('student01', 'PUT', png, 'image/svg+xml'))).status).toBe(422);
  expect((await PUT(await image('student01', 'PUT', Uint8Array.from([1, 2, 3])))).status).toBe(422);
  expect((await PUT(await image('student01', 'PUT', png, 'image/jpeg'))).status).toBe(422);
  expect(
    (await PUT(await image('student01', 'PUT', new Uint8Array(2 * 1024 * 1024 + 1)))).status,
  ).toBe(422);
  expect((await PUT(await image('teacher.ali', 'PUT', png))).status).toBe(403);
  const jpeg = Uint8Array.from([255, 216, 255, 0]);
  const webp = Uint8Array.from([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80]);
  expect((await PUT(await image('student01', 'PUT', jpeg, 'image/jpeg'))).status).toBe(200);
  expect((await PUT(await image('student01', 'PUT', webp, 'image/webp'))).status).toBe(200);
  expect((await PUT(await image('student01', 'PUT', png))).status).toBe(200);
  const own = await GET(await image('student01', 'GET'));
  expect(own.status).toBe(200);
  expect(own.headers.get('content-type')).toBe('image/png');
  expect(own.headers.get('x-content-type-options')).toBe('nosniff');
  expect(new Uint8Array(await own.arrayBuffer())).toEqual(png);
  expect((await GET(await image('student02', 'GET'))).status).toBe(204);
  expect((await DELETE(await image('student02', 'DELETE'))).status).toBe(200);
  expect((await GET(await image('student01', 'GET'))).status).toBe(200);
  expect(
    (await DELETE(await image('student01', 'DELETE', undefined, 'image/png', false))).status,
  ).toBe(403);
  expect((await DELETE(await image('student01', 'DELETE'))).status).toBe(200);
  expect((await GET(await image('student01', 'GET'))).status).toBe(204);
}, 180_000);
