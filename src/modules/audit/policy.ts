import { AppError } from '@/lib/http/errors';
import type { Principal } from '@/modules/auth/service';
export function requireAudit(actor: Principal) {
  if (actor.user.role !== 'ADMIN') throw new AppError('FORBIDDEN');
}
export function redactSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSensitive);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        /password|secret|token|cookie|csrf|session|ratings|answers/i.test(key)
          ? '[REDACTED]'
          : redactSensitive(item),
      ]),
    );
  return value;
}
