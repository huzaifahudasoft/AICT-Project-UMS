import { randomUUID } from 'node:crypto';

// A single, visible ASCII token. Treat malformed or oversized values as absent.
const opaqueId = /^[\x21-\x7e]{1,64}$/;

export function getRequestId(headers: Headers): string {
  const supplied = headers.get('X-Request-Id');
  return supplied && opaqueId.test(supplied) ? supplied : randomUUID();
}
