import { describe, expect, it } from 'vitest';
import { GET } from '@/app/api/v1/health/route';

const url = 'https://campus.example.test/api/v1/health';

describe('GET /api/v1/health', () => {
  it('returns the exact public envelope and a fresh, uncached request ID', async () => {
    const response = GET(new Request(url));
    const requestId = response.headers.get('X-Request-Id');

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('application/json');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await response.json()).toStrictEqual({
      data: { status: 'ok', service: 'campus-atlas' },
      meta: { requestId },
    });
    expect(GET(new Request(url)).headers.get('X-Request-Id')).not.toBe(requestId);
  });

  it('echoes an opaque ID at the 64-character limit in both header and body', async () => {
    const requestId = 'a'.repeat(64);
    const response = GET(new Request(url, { headers: { 'X-Request-Id': requestId } }));

    expect(response.headers.get('X-Request-Id')).toBe(requestId);
    expect(await response.json()).toMatchObject({ meta: { requestId } });
  });

  it.each(['', 'two tokens', 'x'.repeat(65)])('replaces an invalid ID (%j)', (value) => {
    const response = GET(new Request(url, { headers: { 'X-Request-Id': value } }));
    expect(response.headers.get('X-Request-Id')).toMatch(/^[0-9a-f-]{36}$/);
  });
});
