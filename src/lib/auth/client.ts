'use client';

import type { QueryClient } from '@tanstack/react-query';
import { z } from 'zod';

export type BrowserSession = { csrfToken: string; cache?: QueryClient };
let signingOut = false;
const failure = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    fields: z.record(z.string(), z.string()).optional(),
    dependentCounts: z.record(z.string(), z.int().nonnegative()).optional(),
    requestId: z.string(),
  }),
});
export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields: Record<string, string> = {},
    readonly dependentCounts?: Record<string, number>,
    readonly code?: string,
  ) {
    super(message);
  }
}

export const single = <T>(data: z.ZodType<T>) => z.object({ data });
export function messageOf(error: unknown) {
  return error instanceof RequestError
    ? error.message
    : 'Unable to reach Campus Atlas. Please try again.';
}

export function leave(session: BrowserSession, expired = false) {
  session.cache?.clear();
  const next = expired ? `?next=${encodeURIComponent(location.pathname + location.search)}` : '';
  location.replace(`/login${next}`);
}

type Options = {
  method?: 'POST' | 'PUT' | 'PATCH' | 'GET';
  body?: object;
  auth?: BrowserSession;
  version?: number;
  idempotencyKey?: string;
  signal?: AbortSignal;
};
export async function api<T>(path: string, schema: z.ZodType<T>, options: Options = {}) {
  const { method = 'GET', auth, body, version, signal } = options;
  const headers = new Headers({ Accept: 'application/json' });
  if (body) headers.set('Content-Type', 'application/json');
  if (auth && method !== 'GET') headers.set('X-CSRF-Token', auth.csrfToken);
  if (options.idempotencyKey) headers.set('Idempotency-Key', options.idempotencyKey);
  if (version !== undefined) headers.set('If-Match', `"${String(version)}"`);
  const response = await fetch(`/api/v1/${path}`, {
    method,
    headers,
    cache: 'no-store',
    credentials: 'same-origin',
    ...(signal && { signal }),
    ...(body && { body: JSON.stringify(body) }),
  });
  const json: unknown = response.status === 204 ? undefined : await response.json();
  if (!response.ok) {
    if (response.status === 401 && auth && !signingOut) leave(auth, true);
    const { error } = failure.parse(json);
    const message =
      response.status === 429
        ? `Too many attempts. Try again in ${response.headers.get('retry-after') ?? '60'} seconds.`
        : response.status >= 500
          ? `${error.message} Reference: ${error.requestId}`
          : error.message;
    throw new RequestError(
      response.status,
      message,
      error.fields,
      error.dependentCounts,
      error.code,
    );
  }
  return schema.parse(json);
}

export async function signOut(auth: BrowserSession) {
  signingOut = true;
  try {
    await api('auth/logout', z.undefined(), { method: 'POST', auth });
    leave(auth);
  } catch (error) {
    signingOut = false;
    throw error;
  }
}
