import 'server-only';
import { mongo } from 'mongoose';
import { z } from 'zod';
import { failError, okSingle } from '@/lib/http/envelope';
import { AppError } from '@/lib/http/errors';
import { getRequestId } from '@/lib/http/request-id';
import { empty, objectId, type ViewerDto } from '@/modules/auth/dto';
import { resolveSession, scope, type Principal } from '@/modules/auth/service';
import { requireAdmin } from '@/modules/users/policy';
import { LoginLimit } from './rateLimit';
import { cookieToken, requireCsrf, setSessionCookie } from './session';

type Access = 'account' | 'authenticated' | 'admin';
type Context<T> = { actor: Principal; input: T; requestId: string; version: number | undefined };
type Result = Response | Promise<Response>;

export async function respond(request: Request, run: (requestId: string) => Result) {
  const requestId = getRequestId(request.headers);
  try {
    return await run(requestId);
  } catch (error) {
    const duplicate = error instanceof mongo.MongoServerError && error.code === 11000;
    const response = failError(
      duplicate
        ? new AppError('DUPLICATE', 'The email or roll/employee ID is already in use.')
        : error,
      requestId,
    );
    if (error instanceof LoginLimit) response.headers.set('Retry-After', String(error.retryAfter));
    return response;
  }
}

export function sessionResponse(
  result: {
    cookie: { token: string; expiresAt: Date };
    data: { user: ViewerDto; csrfToken: string };
  },
  requestId: string,
) {
  return setSessionCookie(okSingle(result.data, requestId), result.cookie);
}

function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path[0];
    if (typeof key === 'string') fields[key] ??= issue.message;
  }
  throw new AppError('VALIDATION_FAILED', undefined, fields);
}

export async function readInput<T>(request: Request, schema: z.ZodType<T>) {
  const params = new URL(request.url).searchParams;
  const query = Object.fromEntries(params);
  if (Object.keys(query).length !== params.size) throw new AppError('BAD_REQUEST');
  if (request.method === 'GET' || request.method === 'HEAD') return validate(schema, query);
  validate(empty, query);
  const text = await request.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new AppError('BAD_REQUEST');
  }
  return validate(schema, body);
}

function ifMatch(request: Request) {
  const header = request.headers.get('if-match');
  if (header === null || ['GET', 'HEAD'].includes(request.method)) return;
  const value = header.replace(/^"(\d+)"$/, '$1');
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new AppError('VALIDATION_FAILED');
  return Number(value);
}

export function guard<T>(
  access: Access,
  schema: z.ZodType<T>,
  run: (context: Context<T>) => Result,
) {
  return (request: Request) =>
    respond(request, async (requestId) => {
      const identity = await resolveSession(cookieToken(request.headers));
      if (!identity) throw new AppError('UNAUTHENTICATED');
      if (!['GET', 'HEAD'].includes(request.method))
        requireCsrf(request.headers, identity.tokenHash);
      if (identity.user.mustChangePassword && access !== 'account') {
        throw new AppError('FORBIDDEN', 'Change your temporary password to continue.');
      }
      const actor = await scope(identity);
      if (access === 'admin') requireAdmin(actor);
      const input = await readInput(request, schema);
      return run({ actor, input, requestId, version: ifMatch(request) });
    });
}

const recordPath = z.strictObject({ id: objectId });
export function adminAction<T>(
  schema: z.ZodType<T>,
  run: (context: Context<T>, id: string) => Result,
) {
  return (request: Request, context: { params: Promise<{ id: string }> }) =>
    guard('admin', schema, async (auth) => {
      const { id } = validate(recordPath, await context.params);
      return run(auth, id);
    })(request);
}
