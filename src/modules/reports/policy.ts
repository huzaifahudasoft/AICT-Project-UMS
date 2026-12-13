import { staffGrants } from '@/lib/auth';
import { AppError } from '@/lib/http/errors';
import type { Principal } from '@/modules/auth/service';

export function requireDashboard(actor: Principal) {
  if (!actor.capabilities.includes('dashboard.view')) throw new AppError('FORBIDDEN');
}

export function visibleTerms(actor: Principal) {
  return actor.user.role === 'ADMIN' ? {} : { status: { $in: ['ACTIVE', 'CLOSED'] as const } };
}

export function deskGrants(actor: Principal) {
  if (actor.user.role !== 'STAFF' || !actor.user.departmentId) return [];
  return staffGrants.filter((grant) => actor.capabilities.includes(grant));
}
