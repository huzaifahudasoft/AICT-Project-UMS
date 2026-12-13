import { AppError, DependencyConflict } from '@/lib/http/errors';
import type { Principal } from '@/modules/auth/service';
import type { CatalogSearch, Counts, Resource } from './dto';

export function requireManager(actor: Principal) {
  if (actor.user.role !== 'ADMIN' || !actor.capabilities.includes('catalog.manage'))
    throw new AppError('FORBIDDEN');
}

export function readScope(actor: Principal, resource: Resource, query: CatalogSearch) {
  const { role } = actor.user;
  const { capabilities, departmentId } = actor;
  if (resource === 'rooms') {
    if (
      role === 'ADMIN' ||
      role === 'TEACHER' ||
      (role === 'STAFF' && departmentId && capabilities.includes('calendar.draft'))
    )
      return { status: 'ACTIVE' as const };
    throw new AppError('FORBIDDEN');
  }
  if (role === 'ADMIN') return { departmentId: query.departmentId, status: query.status };
  if (query.departmentId && query.departmentId !== departmentId) throw new AppError('FORBIDDEN');
  if (!departmentId || query.status === 'ARCHIVED') return null;
  if (
    role === 'STAFF' &&
    resource !== 'departments' &&
    !capabilities.includes('calendar.draft') &&
    !capabilities.includes('registry.read') &&
    !(resource === 'programs' && capabilities.includes('finance.draft'))
  )
    return null;
  return { departmentId, status: 'ACTIVE' as const };
}

export function checkVersion(actual: number, expected: number | undefined) {
  if (expected === undefined) throw new AppError('PRECONDITION_REQUIRED');
  if (actual !== expected)
    throw new AppError('STALE_VERSION', undefined, { version: String(actual) });
}

export function checkReferences(counts: Counts, archive: boolean, moving: boolean) {
  if (counts.offerings && (archive || moving))
    throw new DependencyConflict(
      `Cannot ${archive ? 'archive' : 'move'} this course. Archive its draft and published offerings first.`,
      counts,
    );
}
