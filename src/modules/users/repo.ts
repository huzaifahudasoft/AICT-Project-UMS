import 'server-only';
import type { ClientSession } from 'mongoose';
import type { DocumentId } from '@/lib/db';
import { models } from '@/lib/db/modelRegistry';
import { AppError } from '@/lib/http/errors';
import type { CreateUser, UserSearch } from './dto';

export async function findUser(id: string, session: ClientSession) {
  const user = await models.users.findById(id).session(session);
  if (!user) throw new AppError('NOT_FOUND');
  return user;
}

export function insertUser(
  fields: Omit<CreateUser, 'temporaryPassword'>,
  passwordHash: string,
  session: ClientSession,
) {
  return new models.users({
    ...fields,
    passwordHash,
    status: 'ACTIVE',
    mustChangePassword: true,
    theme: 'SYSTEM',
    authVersion: 1,
  }).save({ session });
}

export async function search({ page, pageSize, sort, q, status, departmentId, role }: UserSearch) {
  const match = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const filter = {
    ...(status && { status }),
    ...(departmentId && { departmentId }),
    ...(role && { role }),
    ...(q && { $or: [{ fullName: match }, { email: match }, { rollOrEmpId: match }] }),
  };
  const field = sort.replace(/^-/, '');
  const direction = sort.startsWith('-') ? -1 : 1;
  const [rows, total] = await Promise.all([
    models.users
      .find(filter, '-phone -address -authVersion')
      .sort({ [field]: direction, _id: direction })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    models.users.countDocuments(filter),
  ]);
  return { rows, total };
}

export async function options() {
  const [departments, programs] = await Promise.all([
    models.departments.find({ status: 'ACTIVE' }, 'code name').sort({ code: 1 }).lean(),
    models.programs
      .find({ status: 'ACTIVE' }, 'departmentId code name totalSemesters')
      .sort({ code: 1 })
      .lean(),
  ]);
  return { departments, programs };
}

export function department(id: string, session: ClientSession) {
  return models.departments.exists({ _id: id, status: 'ACTIVE' }).session(session);
}

export function program(id: string, session: ClientSession) {
  return models.programs
    .findOne({ _id: id, status: 'ACTIVE' }, 'departmentId totalSemesters')
    .session(session)
    .lean();
}

export function anotherAdmin(id: DocumentId, session: ClientSession) {
  return models.users
    .exists({ _id: { $ne: id }, role: 'ADMIN', status: 'ACTIVE' })
    .session(session);
}

export function hasStaffScope(id: DocumentId, session: ClientSession) {
  return models.staffGrants.exists({ staffId: id }).session(session);
}

export async function hasActiveAssignment(
  id: DocumentId,
  role: 'TEACHER' | 'STUDENT',
  session: ClientSession,
) {
  const term = await models.terms.findOne({ status: 'ACTIVE' }, '_id').session(session).lean();
  if (!term) return false;
  return role === 'TEACHER'
    ? models.offerings
        .exists({ termId: term._id, teacherId: id, status: { $ne: 'ARCHIVED' } })
        .session(session)
    : models.enrollments
        .exists({ termId: term._id, studentId: id, status: 'ENROLLED' })
        .session(session);
}

export function departmentName(id: DocumentId) {
  return models.departments.findById(id, 'name').lean();
}

export function programName(id: DocumentId) {
  return models.programs.findById(id, 'name').lean();
}

export function activeCount(role: CreateUser['role']) {
  return models.users.countDocuments({ role, status: 'ACTIVE' });
}
