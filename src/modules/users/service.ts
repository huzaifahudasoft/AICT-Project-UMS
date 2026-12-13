import 'server-only';
import { roles } from '@/lib/auth';
import { hashPassword, temporaryPassword } from '@/lib/auth/password';
import { audit, identityWrite, revokeAll, type Account } from '@/modules/auth/repo';
import { viewerDto, type Principal } from '@/modules/auth/service';
import type {
  CreateUser,
  DirectoryEntry,
  DirectoryOptions,
  ProfileDto,
  SelfEdit,
  UserEdit,
  UserSearch,
} from './dto';
import { checkLifecycle, checkScope, checkVersion, requireAdmin } from './policy';
import * as repo from './repo';

function entry(user: Account): DirectoryEntry {
  return {
    ...viewerDto(user),
    email: user.email,
    rollOrEmpId: user.rollOrEmpId,
    status: user.status,
    departmentId: user.departmentId?.toString() ?? null,
    programId: user.programId?.toString() ?? null,
    semesterNo: user.semesterNo ?? null,
    version: user.version,
  };
}

export function ownProfile(actor: Principal): ProfileDto {
  const { user } = actor;
  return {
    ...entry(user),
    phone: user.phone ?? '',
    address: user.address ?? '',
    capabilities: actor.capabilities,
  };
}

export function editProfile(
  actor: Principal,
  input: SelfEdit,
  version: number | undefined,
  requestId: string,
) {
  return identityWrite(actor, async (session) => {
    const user = await repo.findUser(String(actor.user._id), session);
    checkVersion(user, version);
    user.set(input);
    user.version++;
    await user.save({ session });
    await audit(session, user._id, 'me.update', user._id, requestId, {
      fields: Object.keys(input),
    });
    return ownProfile({ ...actor, user });
  });
}

export async function directoryOptions(actor: Principal): Promise<DirectoryOptions> {
  requireAdmin(actor);
  const { departments, programs } = await repo.options();
  return {
    departments: departments.map(({ _id, code, name }) => ({ id: String(_id), code, name })),
    programs: programs.map(({ _id, code, name, departmentId, totalSemesters }) => ({
      id: String(_id),
      code,
      name,
      departmentId: String(departmentId),
      totalSemesters,
    })),
  };
}

export async function listUsers(actor: Principal, input: UserSearch) {
  requireAdmin(actor);
  const { rows, total } = await repo.search(input);
  return { data: rows.map(entry), total };
}

async function access(supplied?: string) {
  const password = supplied ?? temporaryPassword();
  return {
    hash: await hashPassword(password),
    issued: supplied ? {} : { temporaryPassword: password },
  };
}

export async function provision(actor: Principal, input: CreateUser, requestId: string) {
  requireAdmin(actor);
  const { temporaryPassword: supplied, ...fields } = input;
  const { hash, issued } = await access(supplied);
  return identityWrite(actor, async (session) => {
    const departmentId = await checkScope(fields.role, fields, session);
    const user = await repo.insertUser({ ...fields, departmentId }, hash, session);
    await audit(session, actor.user._id, 'users.create', user._id, requestId, { role: user.role });
    return { user: entry(user), ...issued };
  });
}

export function editUser(
  actor: Principal,
  id: string,
  input: UserEdit,
  version: number | undefined,
  requestId: string,
) {
  requireAdmin(actor);
  return identityWrite(actor, async (session) => {
    const user = await repo.findUser(id, session);
    checkVersion(user, version);
    const disabling =
      input.status !== undefined && input.status !== 'ACTIVE' && input.status !== user.status;
    const moving =
      (input.departmentId !== undefined && input.departmentId !== user.departmentId?.toString()) ||
      (input.programId !== undefined && input.programId !== user.programId?.toString()) ||
      (input.semesterNo !== undefined && input.semesterNo !== user.semesterNo);
    await checkLifecycle(user, disabling, moving, session);
    if (moving) user.set('departmentId', await checkScope(user.role, input, session, user));
    user.set(input);
    user.version++;
    if (disabling || moving) {
      user.authVersion++;
      await revokeAll(session, user._id);
    }
    await user.save({ session });
    await audit(session, actor.user._id, 'users.update', user._id, requestId, {
      fields: Object.keys(input),
      status: user.status,
    });
    return entry(user);
  });
}

export async function revokeAccess(
  actor: Principal,
  id: string,
  requestId: string,
  reset?: { temporaryPassword?: string | undefined },
) {
  requireAdmin(actor);
  const replacement = reset ? await access(reset.temporaryPassword) : null;
  return identityWrite(actor, async (session) => {
    const user = await repo.findUser(id, session);
    if (replacement) {
      user.passwordHash = replacement.hash;
      user.mustChangePassword = true;
    }
    user.authVersion++;
    user.version++;
    await user.save({ session });
    const { deletedCount } = await revokeAll(session, user._id);
    await audit(
      session,
      actor.user._id,
      replacement ? 'users.reset-password' : 'users.revoke-sessions',
      user._id,
      requestId,
      { revokedCount: deletedCount },
    );
    return replacement
      ? { user: entry(user), ...replacement.issued }
      : { revokedCount: deletedCount };
  });
}

export async function accountOverview(actor: Principal) {
  const { departmentId, programId } = actor.user;
  const [department, program] = await Promise.all([
    departmentId ? repo.departmentName(departmentId) : null,
    programId ? repo.programName(programId) : null,
  ]);
  return { department: department?.name, program: program?.name };
}

export function activeUsersByRole(actor: Principal) {
  requireAdmin(actor);
  return Promise.all(roles.map(async (role) => ({ role, count: await repo.activeCount(role) })));
}
