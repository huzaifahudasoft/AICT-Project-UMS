import 'server-only';
import { Decimal } from 'decimal.js';
import { mongo, type ClientSession, type InferSchemaType } from 'mongoose';
import { z } from 'zod';
import type { DocumentId } from '@/lib/db';
import { AppError } from '@/lib/http/errors';
import { models as db } from '@/lib/db/modelRegistry';
import { identityWrite } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import {
  settingsInput,
  type CatalogSearch,
  type Counts,
  type CourseDto,
  type Paging,
  type Policy,
  type Resource,
  type Settings,
  type SettingsPatch,
  type courseCreate,
  type courseEdit,
  type departmentCreate,
  type policyCreate,
  type programCreate,
  type roomWrite,
} from './dto';
import { checkReferences, checkVersion, readScope, requireManager } from './policy';
import * as repo from './repo';
import {
  defaultSettings,
  type courseSchema,
  type departmentSchema,
  type policySchema,
  type programSchema,
  type roomSchema,
} from './schema';

type Row = { _id: DocumentId };
const base = (row: Row & { code: string; version: number; status: 'ACTIVE' | 'ARCHIVED' }) => ({
  id: String(row._id),
  code: row.code,
  status: row.status,
  version: row.version,
});
const department = (row: Row & InferSchemaType<typeof departmentSchema>) => ({
  ...base(row),
  name: row.name,
});
const program = (row: Row & InferSchemaType<typeof programSchema>) => ({
  ...department(row),
  departmentId: String(row.departmentId),
  totalSemesters: row.totalSemesters,
});
const room = (row: Row & InferSchemaType<typeof roomSchema>) => ({
  ...base(row),
  building: row.building,
  capacity: row.capacity,
});
function course(row: Row & InferSchemaType<typeof courseSchema>, counts?: Counts): CourseDto {
  return {
    ...base(row),
    title: row.title,
    creditHours: row.creditHours,
    departmentId: String(row.departmentId),
    ...(counts && { dependentCounts: counts }),
  };
}
function policy(row: Row & InferSchemaType<typeof policySchema>, active: boolean): Policy {
  return {
    id: String(row._id),
    code: row.code,
    revision: row.revision,
    active,
    threshold: new Decimal(row.threshold.toString()).toFixed(),
    creditCap: row.creditCap,
    qaMinimum: row.qaMinimum,
    bands: row.bands.map(({ min, letter, points }) => ({
      min: new Decimal(min.toString()).toFixed(),
      letter,
      points: new Decimal(points.toString()).toFixed(2),
    })),
  };
}

export async function catalog(actor: Principal, resource: Resource, input: CatalogSearch) {
  const scope = readScope(actor, resource, input);
  const admin = actor.user.role === 'ADMIN';
  if (
    !scope ||
    (!admin && scope.departmentId && !(await repo.activeDepartment(scope.departmentId)))
  )
    return { data: [], total: 0 };
  switch (resource) {
    case 'departments': {
      const { rows, total } = await repo.departments(input, scope);
      return { data: rows.map(department), total };
    }
    case 'programs': {
      const { rows, total } = await repo.programs(input, scope);
      return { data: rows.map(program), total };
    }
    case 'rooms': {
      const { rows, total } = await repo.rooms(input, scope);
      return { data: rows.map(room), total };
    }
    case 'courses': {
      const { rows, total } = await repo.courses(input, scope);
      const counts = admin ? await repo.dependencies(rows.map(({ _id }) => _id)) : null;
      return { data: rows.map((row) => course(row, counts?.get(String(row._id)))), total };
    }
  }
}

async function change<T>(
  actor: Principal,
  requestId: string,
  write: (session: ClientSession, audit: ReturnType<typeof repo.auditor>) => Promise<T>,
) {
  requireManager(actor);
  try {
    return await identityWrite(actor, (session) =>
      write(session, repo.auditor(session, actor.user._id, requestId)),
    );
  } catch (error) {
    if (error instanceof mongo.MongoServerError && error.code === 11000)
      throw new AppError('DUPLICATE', 'That code is already in use.', {
        code: 'Choose a unique code.',
      });
    throw error;
  }
}
async function requireDepartment(id: string, session: ClientSession) {
  if (!(await repo.activeDepartment(id, session)))
    throw new AppError('VALIDATION_FAILED', undefined, {
      departmentId: 'Select an active department.',
    });
}
export function createDepartment(
  actor: Principal,
  input: z.infer<typeof departmentCreate>,
  requestId: string,
) {
  return change(actor, requestId, async (session, audit) => {
    const row = await repo.addDepartment(input).save({ session });
    await audit('departments', row, 'create', Object.keys(input));
    return department(row);
  });
}
export function createProgram(
  actor: Principal,
  input: z.infer<typeof programCreate>,
  requestId: string,
) {
  return change(actor, requestId, async (session, audit) => {
    await requireDepartment(input.departmentId, session);
    const row = await repo.addProgram(input).save({ session });
    await audit('programs', row, 'create', Object.keys(input));
    return program(row);
  });
}
export function saveRoom(
  actor: Principal,
  input: z.infer<typeof roomWrite>,
  version: number | undefined,
  requestId: string,
) {
  return change(actor, requestId, async (session, audit) => {
    let row;
    if ('id' in input) {
      const { id, version: expected, ...fields } = input;
      row = await repo.getRoom(id, session);
      if (!row) throw new AppError('NOT_FOUND');
      checkVersion(row.version, version ?? expected);
      if (version !== undefined && expected !== undefined) checkVersion(row.version, expected);
      if (
        fields.status === 'ARCHIVED' ||
        (fields.capacity !== undefined && fields.capacity < row.capacity)
      ) {
        const minimum = await repo.largestBooking(row._id, session);
        if (
          minimum &&
          (fields.status === 'ARCHIVED' || (fields.capacity ?? row.capacity) < minimum)
        )
          throw new AppError(
            'CONFLICT',
            `Published classes require this room with at least ${String(minimum)} seats.`,
          );
      }
      row.set(fields);
      row.version++;
    } else row = repo.addRoom(input);
    await row.save({ session });
    await audit('rooms', row, 'id' in input ? 'update' : 'create', Object.keys(input));
    return room(row);
  });
}
export function createCourse(
  actor: Principal,
  input: z.infer<typeof courseCreate>,
  requestId: string,
) {
  return change(actor, requestId, async (session, audit) => {
    await requireDepartment(input.departmentId, session);
    const row = await repo.addCourse(input).save({ session });
    await audit('courses', row, 'create', Object.keys(input));
    return course(row, { offerings: 0, enrollments: 0 });
  });
}
export function editCourse(
  actor: Principal,
  id: string,
  input: z.infer<typeof courseEdit>,
  version: number | undefined,
  requestId: string,
) {
  return change(actor, requestId, async (session, audit) => {
    const row = await repo.getCourse(id, session);
    if (!row) throw new AppError('NOT_FOUND');
    checkVersion(row.version, version);
    const counts = (await repo.dependencies([row._id], session)).get(id);
    if (!counts) throw new AppError('INTERNAL_ERROR');
    const archive = input.status === 'ARCHIVED';
    checkReferences(
      counts,
      archive,
      !!input.departmentId && !row.departmentId.equals(input.departmentId),
    );
    if (!archive || input.departmentId)
      await requireDepartment(input.departmentId ?? String(row.departmentId), session);
    row.set(input);
    row.version++;
    await row.save({ session });
    await audit('courses', row, archive ? 'archive' : 'update', Object.keys(input));
    return course(row, counts);
  });
}

export async function listPolicies(actor: Principal, input: Paging) {
  const { rows, total, active } = await repo.policies(input, actor.user.role === 'ADMIN');
  return { data: rows.map((row) => policy(row, active.has(String(row._id)))), total };
}
export function createPolicy(
  actor: Principal,
  input: z.infer<typeof policyCreate>,
  requestId: string,
) {
  return change(actor, requestId, async (session, audit) => {
    const row = await repo.addPolicy(input, session);
    await audit('policies', row, 'create', Object.keys(input));
    return policy(row, false);
  });
}

const contactFields = z.object(settingsInput.shape.contact.shape).partial();
export async function getSettings(session: ClientSession | null = null): Promise<Settings> {
  const rows = await repo.settings(session);
  const values = new Map(rows.map((row) => [row.key, row.value as unknown]));
  const { branding, timezone, serviceCategories } = settingsInput.shape;
  const contact = contactFields.safeParse(values.get('contact')).data;
  return {
    branding: branding.safeParse(values.get('branding')).data ?? defaultSettings.branding,
    ...(settingsInput.shape.accentColor.safeParse(values.get('accentColor')).data && {
      accentColor: settingsInput.shape.accentColor.parse(values.get('accentColor')),
    }),
    timezone: timezone.safeParse(values.get('timezone')).data ?? defaultSettings.timezone,
    serviceCategories:
      serviceCategories.safeParse(values.get('serviceCategories')).data ??
      defaultSettings.serviceCategories,
    contact: {
      email: contact?.email ?? defaultSettings.contact.email,
      phone: contact?.phone ?? defaultSettings.contact.phone,
      address: contact?.address ?? defaultSettings.contact.address,
    },
    version: rows.reduce((total, row) => total + row.version, 1),
  };
}
export function editSettings(
  actor: Principal,
  input: SettingsPatch,
  version: number | undefined,
  requestId: string,
) {
  return change(actor, requestId, async (session) => {
    const current = await getSettings(session);
    if (version !== undefined) checkVersion(current.version, version);
    for (const key of settingsInput.keyof().options) {
      if (input[key] === undefined) continue;
      const value = key === 'contact' ? { ...current.contact, ...input.contact } : input[key];
      const row = await repo.putSetting(key, value, actor.user._id, session);
      await new db.audit({
        actorId: actor.user._id,
        requestId,
        entity: 'settings',
        entityId: row._id,
        action: 'settings.update',
        sanitizedDiff: {
          fields: [key],
          version: row.version,
          before: key === 'contact' ? '[REDACTED]' : (current[key] ?? null),
          after: key === 'contact' ? '[REDACTED]' : value,
        },
      }).save({ session });
    }
    return getSettings(session);
  });
}
