import 'server-only';
import type { ClientSession } from 'mongoose';
import type { z } from 'zod';
import type { DocumentId } from '@/lib/db';
import { models as db } from '@/lib/db/modelRegistry';
import type {
  CatalogSearch,
  Counts,
  Paging,
  Resource,
  SettingsPatch,
  departmentCreate,
  programCreate,
  roomCreate,
  courseCreate,
  policyCreate,
} from './dto';
import type { readScope } from './policy';

type Scope = NonNullable<ReturnType<typeof readScope>>;
export function literal(value: string) {
  return new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}
function filter({ q }: Paging, { status, departmentId }: Scope, field: string) {
  return {
    ...(departmentId && { departmentId }),
    ...(status && { status }),
    ...(q && { $or: [{ code: literal(q) }, { [field]: literal(q) }] }),
  };
}
export function options({ page, pageSize, sort }: Omit<Paging, 'q'>) {
  const direction = sort.startsWith('-') ? -1 : 1;
  const order: Record<string, 1 | -1> = { [sort.replace(/^-/, '')]: direction, _id: direction };
  return { skip: (page - 1) * pageSize, limit: pageSize, sort: order };
}
export async function page<T>(find: PromiseLike<T[]>, count: PromiseLike<number>) {
  const [rows, total] = await Promise.all([find, count]);
  return { rows, total };
}

export function departments(query: CatalogSearch, scope: Scope) {
  const { departmentId, ...rest } = filter(query, scope, 'name');
  const where = { ...rest, ...(departmentId && { _id: departmentId }) };
  return page(
    db.departments.find(where, null, options(query)).lean(),
    db.departments.countDocuments(where),
  );
}
export function programs(query: CatalogSearch, scope: Scope) {
  const where = filter(query, scope, 'name');
  return page(
    db.programs.find(where, null, options(query)).lean(),
    db.programs.countDocuments(where),
  );
}
export function rooms(query: CatalogSearch, scope: Scope) {
  const { building, minCapacity } = query;
  const where = {
    ...filter(query, scope, 'building'),
    ...(minCapacity && { capacity: { $gte: minCapacity } }),
    ...(building && { building: literal(building) }),
  };
  return page(db.rooms.find(where, null, options(query)).lean(), db.rooms.countDocuments(where));
}
export function courses(query: CatalogSearch, scope: Scope) {
  const where = filter(query, scope, 'title');
  return page(
    db.courses.find(where, null, options(query)).lean(),
    db.courses.countDocuments(where),
  );
}
export function activeDepartment(id: string, session: ClientSession | null = null) {
  return db.departments.exists({ _id: id, status: 'ACTIVE' }).session(session);
}

export async function dependencies(ids: DocumentId[], session: ClientSession | null = null) {
  const counts = new Map<string, Counts>(
    ids.map((id) => [String(id), { offerings: 0, enrollments: 0 }]),
  );
  if (!ids.length) return counts;
  const group = { $group: { _id: '$courseId', count: { $sum: 1 } } };
  type Total = { _id: DocumentId; count: number };
  const offerings = await db.offerings
    .aggregate<Total>([{ $match: { courseId: { $in: ids }, status: { $ne: 'ARCHIVED' } } }, group])
    .session(session);
  const enrollments = await db.enrollments
    .aggregate<Total>([{ $match: { courseId: { $in: ids }, status: 'ENROLLED' } }, group])
    .session(session);
  for (const [key, rows] of [
    ['offerings', offerings],
    ['enrollments', enrollments],
  ] as const)
    for (const row of rows) {
      const item = counts.get(String(row._id));
      if (item) item[key] = row.count;
    }
  return counts;
}

export async function largestBooking(roomId: DocumentId, session: ClientSession) {
  const ids = await db.slots
    .distinct('offeringId', { roomId, status: 'PUBLISHED' })
    .session(session);
  const offering = await db.offerings
    .findOne({ _id: { $in: ids }, status: 'PUBLISHED' }, 'capacity')
    .session(session)
    .sort({ capacity: -1 })
    .lean();
  return offering?.capacity ?? 0;
}

export const addDepartment = (input: z.infer<typeof departmentCreate>) => new db.departments(input);
export const addProgram = (input: z.infer<typeof programCreate>) => new db.programs(input);
export const addRoom = (input: z.infer<typeof roomCreate>) => new db.rooms(input);
export const addCourse = (input: z.infer<typeof courseCreate>) => new db.courses(input);
export const getRoom = (id: string, session: ClientSession) =>
  db.rooms.findById(id).session(session);
export const getCourse = (id: string, session: ClientSession) =>
  db.courses.findById(id).session(session);

export async function policies(query: Paging, all: boolean) {
  const active = await db.terms.distinct('policyId', { status: 'ACTIVE' });
  const where = {
    ...(all ? {} : { _id: { $in: active } }),
    ...(query.q && { code: literal(query.q) }),
  };
  const result = await page(
    db.policies.find(where, null, options(query)).lean(),
    db.policies.countDocuments(where),
  );
  return { ...result, active: new Set(active.map(String)) };
}
export async function addPolicy(fields: z.infer<typeof policyCreate>, session: ClientSession) {
  const { code } = fields;
  const latest = await db.policies
    .findOne({ code }, 'revision')
    .sort({ revision: -1 })
    .session(session)
    .lean();
  return new db.policies({ ...fields, revision: (latest?.revision ?? 0) + 1 }).save({ session });
}

export function settings(session: ClientSession | null = null) {
  return db.settings.find({}, 'key value version').session(session).lean();
}
export async function putSetting(
  key: keyof SettingsPatch,
  value: unknown,
  actorId: DocumentId,
  session: ClientSession,
) {
  const setting = (await db.settings.findOne({ key }).session(session)) ?? new db.settings({ key });
  if (!setting.isNew) setting.version++;
  setting.set({ value, changedBy: actorId });
  return setting.save({ session });
}

export function auditor(session: ClientSession, actorId: DocumentId, requestId: string) {
  return (
    entity: Resource | 'policies' | 'settings',
    row: { _id: DocumentId; version: number },
    action: 'create' | 'update' | 'archive',
    fields: string[],
  ) =>
    new db.audit({
      actorId,
      requestId,
      entity,
      entityId: row._id,
      action: `${entity}.${action}`,
      sanitizedDiff: { fields, version: row.version },
    }).save({ session });
}
