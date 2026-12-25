import { AppError } from '@/lib/http/errors';
import type { Principal } from '@/modules/auth/service';
export function requireAdmin(actor: Principal) {
  if (actor.user.role !== 'ADMIN') throw new AppError('FORBIDDEN');
}
export function requireStudent(actor: Principal) {
  if (actor.user.role !== 'STUDENT') throw new AppError('FORBIDDEN');
}
export function caseScope(actor: Principal, departmentId?: string) {
  if (actor.user.role === 'ADMIN') return departmentId ? { departmentId } : {};
  if (actor.user.role === 'STUDENT') {
    if (departmentId) throw new AppError('FORBIDDEN');
    return { studentId: String(actor.user._id) };
  }
  const department = actor.staff?.departmentId;
  if (
    actor.user.role !== 'STAFF' ||
    !department ||
    !actor.staff?.grants.includes('cases.triage') ||
    !actor.capabilities.includes('cases.triage') ||
    (departmentId && department !== departmentId)
  )
    throw new AppError('FORBIDDEN');
  return { departmentId: department };
}
export function requireTriage(actor: Principal, departmentId: string) {
  if (actor.user.role !== 'ADMIN' && actor.user.role !== 'STAFF') throw new AppError('FORBIDDEN');
  caseScope(actor, departmentId);
}
