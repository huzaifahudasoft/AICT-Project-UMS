import 'server-only';
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { AppError } from '@/lib/http/errors';
import { normalizeLogin } from '@/modules/auth/dto';

const buckets = new Map<string, { hits: number; until: number }>();
const windowMs = 60_000;

export class LoginLimit extends AppError {
  constructor(readonly retryAfter: number) {
    super('RATE_LIMITED');
  }
}

function take(key: string, limit: number, now: number) {
  let bucket = buckets.get(key);
  if (!bucket || bucket.until <= now) {
    if (buckets.size >= 10_000) {
      for (const [id, entry] of buckets) if (entry.until <= now) buckets.delete(id);
      if (buckets.size >= 10_000) throw new LoginLimit(60);
    }
    bucket = { hits: 0, until: now + windowMs };
    buckets.set(key, bucket);
  }
  if (bucket.hits >= limit) throw new LoginLimit(Math.ceil((bucket.until - now) / 1000));
  bucket.hits++;
}

export function limitLogin(headers: Headers, login: string) {
  const address =
    headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? headers.get('x-real-ip');
  const ip = address && isIP(address) ? address : 'unknown';
  const key = createHash('sha256').update(normalizeLogin(login)).digest('hex');
  const now = Date.now();
  take(`ip:${ip}`, 40, now);
  take(key, 5, now);
  return () => buckets.delete(key);
}
