import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import { GET } from '@/app/api/v1/health/route';
import { healthEnvelope } from '@/lib/http/health';

const api = parseDocument(readFileSync('docs/openapi.yaml', 'utf8'));
const endpoint = 'https://campus.example.test/api/v1/health';
const headers = { 'X-Request-Id': 'api-test:001' };

describe('public health transport', () => {
  it('serves the public OpenAPI 3.1 operation without a session', async () => {
    expect(api.errors).toEqual([]);
    expect(api.warnings).toEqual([]);
    expect(api.toJS()).toMatchObject({
      openapi: '3.1.0',
      servers: [{ url: '/api/v1' }],
      paths: { '/health': { get: { security: [] } } },
    });

    const response = GET(new Request(endpoint, { headers }));
    expect(response.status).toBe(200);
    expect(response.headers.has('Set-Cookie')).toBe(false);
    expect(healthEnvelope.parse(await response.json()).meta.requestId).toBe('api-test:001');
    expect(api.hasIn(['paths', '/health', 'get', 'responses', '200'])).toBe(true);
  });

  it('rejects unknown fields with a correlated 422 without reflecting input', async () => {
    const response = GET(new Request(`${endpoint}?unexpected=private`, { headers }));
    expect(response.status).toBe(422);
    expect(api.hasIn(['paths', '/health', 'get', 'responses', '422'])).toBe(true);
    expect(response.headers.get('X-Request-Id')).toBe('api-test:001');
    expect(await response.json()).toStrictEqual({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'The health check accepts no query parameters.',
        requestId: 'api-test:001',
      },
    });
  });
});
