import 'server-only';
import { AppError } from '@/lib/http/errors';
import { identityWrite } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import { checkVersion } from '@/modules/catalog/policy';
import type { GrantRecord, GrantSearch, GrantWrite, RegistrySearch } from './dto';
import { ownGrants, registryDepartment, requireGrantManager } from './policy';
import * as repo from './repo';

export async function getStaffGrants(actor: Principal, query: GrantSearch) {
  if (actor.user.role !== 'ADMIN') return { data: ownGrants(actor, query) };
  requireGrantManager(actor);
  const { rows, total } = await repo.records(query);
  const data: GrantRecord[] = rows.map((row) => ({
    staffId: String(row.staffId),
    departmentId: String(row.departmentId),
    grants: row.grants,
    version: row.version,
    grantedBy: String(row.grantedBy),
    reason: row.reason,
  }));
  return { data, total };
}

export function updateStaffGrants(
  {
    actor,
    input,
    requestId,
    version,
  }: { actor: Principal; input: GrantWrite; requestId: string; version?: number | undefined },
  staffId: string,
) {
  requireGrantManager(actor);
  return identityWrite(actor, async (session) => {
    const user = await repo.target(staffId, session);
    if (!user) throw new AppError('NOT_FOUND');
    if (user.role !== 'STAFF')
      throw new AppError('VALIDATION_FAILED', 'Only Staff accounts can receive desk grants.');
    const { departmentId, grants, reason } = input;
    if (!user.departmentId?.equals(departmentId))
      throw new AppError('VALIDATION_FAILED', 'The Staff department does not match.', {
        departmentId: 'Use the department on the Staff account.',
      });
    const row = (await repo.current(user._id, session)) ?? repo.newRecord(user._id);
    const actual = row.isNew ? 0 : row.version;
    checkVersion(actual, input.version);
    if (version !== undefined) checkVersion(actual, version);
    const before = row.isNew ? [] : [...row.grants];
    const lostScope =
      !row.isNew &&
      (!row.departmentId.equals(departmentId) ||
        (before.includes('cases.triage') && !grants.includes('cases.triage')));
    const actorId = actor.user._id;
    row.set({ departmentId, grants, reason, grantedBy: actorId, version: actual + 1 });
    await row.save({ session });
    await repo.invalidateSessions(user._id, session);
    const requeuedCount = lostScope ? await repo.requeue(user._id, actorId, session) : 0;
    await repo.audit(session, requestId, row, before, requeuedCount);
    return { staffId, departmentId, grants, version: row.version, requeuedCount };
  });
}

export async function searchRegistryStudents(actor: Principal, query: RegistrySearch) {
  const departmentId = registryDepartment(actor, query.departmentId);
  const { rows, total } = await repo.students(query, departmentId);
  return { data: rows, total };
}
