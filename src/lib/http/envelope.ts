import { ZodError } from 'zod';
import { AppError, DependencyConflict, IncompleteMarks } from './errors';

function json(body: unknown, requestId: string, status: number): Response {
  return Response.json(body, {
    status,
    headers: { 'X-Request-Id': requestId, 'Cache-Control': 'no-store' },
  });
}

export function okSingle(
  data: unknown,
  requestId: string,
  status: 200 | 201 | 202 = 200,
): Response {
  return json({ data, meta: { requestId } }, requestId, status);
}

type ListMeta = { requestId: string; page: number; pageSize: number; total: number };

export function okList(
  data: readonly unknown[],
  { requestId, page, pageSize, total }: ListMeta,
): Response {
  return json({ data, meta: { requestId, page, pageSize, total } }, requestId, 200);
}

export function failError(err: unknown, requestId: string): Response {
  const { code, status, message, fields } =
    err instanceof AppError
      ? err
      : new AppError(err instanceof ZodError ? 'VALIDATION_FAILED' : 'INTERNAL_ERROR');
  const dependentCounts = err instanceof DependencyConflict ? err.dependentCounts : undefined;
  const incompleteCount = err instanceof IncompleteMarks ? err.incompleteCount : undefined;
  return json(
    { error: { code, message, fields, dependentCounts, incompleteCount, requestId } },
    requestId,
    status,
  );
}

export function sanitizeCsvCell(value: string): string {
  return /^[=+@\t\r-]/.test(value) ? `'${value}` : value;
}
