import { AppError } from '@/lib/http/errors';
import type { Principal } from '@/modules/auth/service';
export function requireAdmin(actor: Principal) {
  if (actor.user.role !== 'ADMIN') throw new AppError('FORBIDDEN');
}
export function requireStudent(actor: Principal) {
  if (actor.user.role !== 'STUDENT') throw new AppError('FORBIDDEN');
}
export function requireTranscript(actor: Principal, studentId: string) {
  if (
    actor.user.role !== 'ADMIN' &&
    (actor.user.role !== 'STUDENT' || String(actor.user._id) !== studentId)
  )
    throw new AppError('FORBIDDEN');
}
export function requireResultReader(actor: Principal) {
  if (actor.user.role !== 'ADMIN' && actor.user.role !== 'TEACHER') throw new AppError('FORBIDDEN');
}
