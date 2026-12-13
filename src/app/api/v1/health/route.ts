import { z } from 'zod';
import type { HealthEnvelope } from '@/lib/http/health';
import { getRequestId } from '@/lib/http/request-id';

export const runtime = 'nodejs';

const healthQuery = z.strictObject({});

// Public liveness only. Database, migration and worker readiness are separate checks.
export function GET(request: Request): Response {
  const requestId = getRequestId(request.headers);
  const headers = { 'X-Request-Id': requestId, 'Cache-Control': 'no-store' };
  const query = Object.fromEntries(new URL(request.url).searchParams);

  if (!healthQuery.safeParse(query).success) {
    return Response.json(
      {
        error: {
          code: 'VALIDATION_FAILED',
          message: 'The health check accepts no query parameters.',
          requestId,
        },
      },
      { status: 422, headers },
    );
  }

  const body: HealthEnvelope = {
    data: { status: 'ok', service: 'campus-atlas' },
    meta: { requestId },
  };
  return Response.json(body, { headers });
}
