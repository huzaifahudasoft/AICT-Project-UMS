import { z } from 'zod';
import { staffGrants } from '@/lib/auth';
import { objectId } from '@/modules/auth/dto';
import { paging, positive } from '@/modules/catalog/dto';
import { statuses } from '@/modules/users/dto';

const grants = z
  .array(z.enum(staffGrants))
  .max(staffGrants.length)
  .refine((values) => new Set(values).size === values.length, 'Select each grant only once.');
export const effectiveGrants = z.strictObject({
  departmentId: objectId,
  grants,
  version: z.int().nonnegative(),
});
export const grantWrite = effectiveGrants.extend({
  reason: z.string().trim().min(1, 'Enter an audit reason.').max(500),
});
export const grantRecord = grantWrite.extend({ staffId: objectId, grantedBy: objectId });
export const grantsSaved = effectiveGrants.extend({
  staffId: objectId,
  requeuedCount: z.int().nonnegative(),
});
export const grantSearch = paging.omit({ q: true }).extend({
  departmentId: objectId.optional(),
  staffId: objectId.optional(),
  sort: z
    .string()
    .regex(/^-?(staffId|departmentId|updatedAt)$/)
    .default('staffId'),
});

const semester = z.int().min(1).max(16);
const status = z.enum(statuses);
export const registrySearch = paging.extend({
  departmentId: objectId.optional(),
  programId: objectId.optional(),
  semesterNo: positive.pipe(semester).optional(),
  status: status.optional(),
  sort: z
    .string()
    .regex(/^-?(fullName|rollOrEmpId|semesterNo|status)$/)
    .default('fullName'),
});
const registration = z.strictObject({
  courseCode: z.string(),
  courseTitle: z.string(),
  section: z.string(),
  credits: z.int().positive(),
  status: z.enum(['ENROLLED', 'WITHDRAWN']),
});
export const registryStudent = z.strictObject({
  id: objectId,
  fullName: z.string(),
  rollOrEmpId: z.string(),
  departmentId: objectId,
  programId: objectId,
  programCode: z.string(),
  semesterNo: semester,
  status,
  registrations: registration.array(),
});

export type EffectiveGrantsDto = z.infer<typeof effectiveGrants>;
export type GrantWrite = z.infer<typeof grantWrite>;
export type GrantSearch = z.infer<typeof grantSearch>;
export type GrantRecord = z.infer<typeof grantRecord>;
export type RegistrySearch = z.infer<typeof registrySearch>;
export type RegistryStudent = z.infer<typeof registryStudent>;
export const registryDefaults = registrySearch.parse({});
export function registryQuery(filters: RegistrySearch, includeSearch = false) {
  const params = new URLSearchParams();
  for (const key of ['page', 'pageSize', 'sort', 'programId', 'semesterNo', 'status'] as const) {
    const value = filters[key];
    if (value !== undefined && value !== registryDefaults[key]) params.set(key, String(value));
  }
  if (includeSearch && filters.q) params.set('q', filters.q);
  return params.size ? `?${params.toString()}` : '';
}
