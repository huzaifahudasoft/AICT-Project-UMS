import type { ClientSession } from 'mongoose';
import type { Role } from '@/lib/auth';
import { AppError } from '@/lib/http/errors';
import type { Account } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import type { UserEdit } from './dto';
import * as repo from './repo';

export function requireAdmin(actor: Principal) {
  if (actor.user.role !== 'ADMIN' || !actor.capabilities.includes('users.manage'))
    throw new AppError('FORBIDDEN');
}

export function checkVersion(user: Account, expected: number | undefined) {
  if (expected !== undefined && user.version !== expected) throw new AppError('STALE_VERSION');
}

function invalid(key: string, message: string): never {
  throw new AppError('VALIDATION_FAILED', undefined, { [key]: message });
}

export async function checkScope(
  role: Role,
  input: UserEdit,
  session: ClientSession,
  user?: Account,
) {
  let { departmentId } = input;
  if (role === 'STUDENT') {
    const programId = input.programId ?? user?.programId?.toString();
    const semester = input.semesterNo ?? user?.semesterNo;
    const program = programId && (await repo.program(programId, session));
    if (!program) invalid('programId', 'Select an active program.');
    if (!semester || semester > program.totalSemesters)
      invalid('semesterNo', 'Choose a semester in this program.');
    if (departmentId && departmentId !== String(program.departmentId))
      invalid('departmentId', 'Select the department of this program.');
    departmentId = String(program.departmentId);
  } else if (input.programId || input.semesterNo)
    invalid('programId', 'Only students have a program and semester.');
  if (departmentId && !(await repo.department(departmentId, session)))
    invalid('departmentId', 'Select an active department.');
  return departmentId;
}

export async function checkLifecycle(
  user: Account,
  disabling: boolean,
  moving: boolean,
  session: ClientSession,
) {
  const { _id, role } = user;
  if (disabling && role === 'ADMIN' && !(await repo.anotherAdmin(_id, session))) {
    throw new AppError('CONFLICT', 'Keep at least one active administrator.');
  }
  if (
    (disabling || moving) &&
    role === 'TEACHER' &&
    (await repo.hasActiveAssignment(_id, role, session))
  ) {
    throw new AppError('CONFLICT', 'Reassign this teacher’s active-term offerings first.');
  }
  if (moving && role === 'STUDENT' && (await repo.hasActiveAssignment(_id, role, session))) {
    throw new AppError('CONFLICT', 'Program and semester are locked during active registration.');
  }
  if (moving && role === 'STAFF' && (await repo.hasStaffScope(_id, session))) {
    throw new AppError(
      'CONFLICT',
      'Resolve existing department grants before moving this account.',
    );
  }
}
