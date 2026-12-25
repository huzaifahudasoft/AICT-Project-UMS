import { z } from 'zod';
import { failError, okSingle } from '@/lib/http/envelope';
import { AppError } from '@/lib/http/errors';
import type { HealthEnvelope } from '@/lib/http/health';
import { getRequestId } from '@/lib/http/request-id';

export const runtime = 'nodejs';

const healthQuery = z.strictObject({});

export function GET(request: Request): Response {
  const requestId = getRequestId(request.headers);
  const query = Object.fromEntries(new URL(request.url).searchParams);
  if (!healthQuery.safeParse(query).success) {
    return failError(
      new AppError('VALIDATION_FAILED', 'The health check accepts no query parameters.'),
      requestId,
    );
  }
  const data: HealthEnvelope['data'] = { status: 'ok', service: 'campus-atlas' };
  return okSingle(data, requestId);
}
