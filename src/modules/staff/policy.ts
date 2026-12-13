import { AppError } from '@/lib/http/errors';
import type { Principal } from '@/modules/auth/service';
import type { GrantSearch } from './dto';

export function requireGrantManager(actor: Principal) {
  if (actor.user.role !== 'ADMIN' || !actor.capabilities.includes('grants.manage'))
    throw new AppError('FORBIDDEN');
}

export function ownGrants({ user, staff }: Principal, { staffId, departmentId }: GrantSearch) {
  if (
    user.role !== 'STAFF' ||
    user.mustChangePassword ||
    !staff ||
    (staffId && !user._id.equals(staffId)) ||
    (departmentId && departmentId !== staff.departmentId)
  )
    throw new AppError('FORBIDDEN');
  return staff;
}

export function canReadRegistry({ user, staff, capabilities }: Principal) {
  return (
    user.role === 'STAFF' &&
    staff?.grants.includes('registry.read') &&
    capabilities.includes('registry.read')
  );
}
export function registryDepartment(actor: Principal, requested?: string) {
  if (actor.user.role === 'ADMIN' && actor.capabilities.includes('users.manage')) return requested;
  const departmentId = actor.staff?.departmentId;
  if (!canReadRegistry(actor) || !departmentId || (requested && requested !== departmentId))
    throw new AppError('FORBIDDEN');
  return departmentId;
}
