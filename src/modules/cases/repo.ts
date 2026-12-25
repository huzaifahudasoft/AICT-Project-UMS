import 'server-only';
import type { ClientSession } from 'mongoose';
import { models as db } from '@/lib/db/modelRegistry';
import { AppError } from '@/lib/http/errors';
export { db };
export async function getCase(id: string, session: ClientSession | null = null) {
  const row = await db.cases.findById(id).session(session);
  if (!row) throw new AppError('NOT_FOUND');
  return row;
}
export async function requireAssignee(id: string, departmentId: string, session: ClientSession) {
  const staff = await db.users
    .exists({ _id: id, role: 'STAFF', status: 'ACTIVE', departmentId })
    .session(session);
  const grant = await db.staffGrants
    .exists({ staffId: id, departmentId, grants: 'cases.triage' })
    .session(session);
  if (!staff || !grant)
    throw new AppError('VALIDATION_FAILED', 'Select active triage Staff in the case department.');
}
