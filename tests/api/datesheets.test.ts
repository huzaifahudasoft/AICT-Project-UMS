import { expect, it } from 'vitest';
import { GET as list } from '@/app/api/v1/datesheets/route';
import { PUT, DELETE } from '@/app/api/v1/datesheets/[termId]/route';
import { GET as download } from '@/app/api/v1/datesheets/[termId]/download/route';
import { models } from '@/lib/db/modelRegistry';
import { demoApi } from '../helpers/demoApi';
const request = demoApi('datesheets-test');
it('protects and validates uploads, replaces safely and serves authenticated attachments', async () => {
  const term = await models.terms.findOne({ status: 'ACTIVE' }).orFail();
  const id = String(term._id);
  const path = `datesheets/${id}`;
  const context = { params: Promise.resolve({ termId: id }) };
  async function upload(user: string, bytes: Uint8Array, type: string, csrf = true) {
    const base = await request(path, user, { method: 'PUT' });
    const headers = new Headers(base.headers);
    headers.delete('content-type');
    if (!csrf) headers.delete('x-csrf-token');
    const form = new FormData();
    form.append('file', new File([Uint8Array.from(bytes)], '../exam.pdf', { type }));
    return PUT(new Request(base.url, { method: 'PUT', headers, body: form }), context);
  }
  const pdf = new TextEncoder().encode('%PDF-1.4\nhello');
  expect((await download(await request(`${path}/download`, ''), context)).status).toBe(401);
  expect((await download(await request(`${path}/download`, 'student01'), context)).status).toBe(
    404,
  );
  expect((await upload('student01', pdf, 'application/pdf')).status).toBe(403);
  expect((await upload('admin', pdf, 'application/pdf', false)).status).toBe(403);
  expect((await upload('admin', pdf, 'image/svg+xml')).status).toBe(422);
  expect((await upload('admin', pdf, 'image/png')).status).toBe(422);
  expect(
    (await upload('admin', new Uint8Array(8 * 1024 * 1024 + 1), 'application/pdf')).status,
  ).toBe(422);
  expect((await upload('admin', pdf, 'application/pdf')).status).toBe(200);
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1]);
  expect((await upload('admin', png, 'image/png')).status).toBe(200);
  const metadata = await list(await request('datesheets', 'student01'));
  expect(metadata.status).toBe(200);
  expect(JSON.stringify(await metadata.json())).not.toContain('data.buffer');
  const result = await download(await request(`${path}/download`, 'student01'), context);
  expect(result.status).toBe(200);
  expect(result.headers.get('content-disposition')).toMatch(
    /^attachment; filename="[A-Za-z0-9._-]+"$/,
  );
  expect(result.headers.get('x-content-type-options')).toBe('nosniff');
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(new Uint8Array(await result.arrayBuffer())).toEqual(png);
  expect(
    (await DELETE(await request(path, 'student01', { method: 'DELETE' }), context)).status,
  ).toBe(403);
  expect((await DELETE(await request(path, 'admin', { method: 'DELETE' }), context)).status).toBe(
    200,
  );
  expect((await download(await request(`${path}/download`, 'student01'), context)).status).toBe(
    404,
  );
}, 180_000);
