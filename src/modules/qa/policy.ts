import { AppError } from '@/lib/http/errors';
import type { Principal } from '@/modules/auth/service';
export function requireAdmin(actor: Principal) {
  if (actor.user.role !== 'ADMIN') throw new AppError('FORBIDDEN');
}
export function requireStudent(actor: Principal) {
  if (actor.user.role !== 'STUDENT') throw new AppError('FORBIDDEN');
}
export function requireReader(actor: Principal) {
  if (actor.user.role === 'STAFF') throw new AppError('FORBIDDEN');
}
export function requireSummary(actor: Principal, teacherId: { toString(): string }) {
  if (
    actor.user.role !== 'ADMIN' &&
    (actor.user.role !== 'TEACHER' || String(actor.user._id) !== String(teacherId))
  )
    throw new AppError('FORBIDDEN');
}
export function windowState(opensAt: Date, closesAt: Date, now = new Date()) {
  return now < opensAt
    ? ('UPCOMING' as const)
    : now < closesAt
      ? ('OPEN' as const)
      : ('CLOSED' as const);
}
