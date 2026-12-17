import { staffGrants } from '@/lib/auth';
import { AppError } from '@/lib/http/errors';
import type { Principal } from '@/modules/auth/service';

export function requireDashboard(actor: Principal) {
  if (!actor.capabilities.includes('dashboard.view')) throw new AppError('FORBIDDEN');
}

export function deskGrants(actor: Principal) {
  if (actor.user.role !== 'STAFF' || !actor.user.departmentId) return [];
  return staffGrants.filter((grant) => actor.capabilities.includes(grant));
}

export function requireReport(
  actor: Principal,
  kind: string,
  departmentId?: string,
  exporting = false,
) {
  if (actor.user.role === 'STUDENT') throw new AppError('FORBIDDEN');
  if (actor.user.role === 'ADMIN') return;
  if (actor.user.role === 'TEACHER') {
    if (
      !['enrollment', 'attendance-risk', 'results-distribution'].includes(kind) ||
      (exporting && kind === 'results-distribution')
    )
      throw new AppError('FORBIDDEN');
    return;
  }
  if (
    exporting ||
    !actor.user.departmentId ||
    (departmentId && departmentId !== String(actor.user.departmentId))
  )
    throw new AppError('FORBIDDEN');
  const permitted =
    (kind === 'enrollment' && actor.capabilities.includes('registry.read')) ||
    (kind === 'cases' && actor.capabilities.includes('cases.triage')) ||
    (kind === 'finance-aging' &&
      (actor.capabilities.includes('finance.draft') ||
        actor.capabilities.includes('finance.post')));
  if (!permitted) throw new AppError('FORBIDDEN');
}
