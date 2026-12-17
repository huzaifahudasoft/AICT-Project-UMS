import { z } from 'zod';
import { objectId } from '@/modules/auth/dto';
import { departmentCreate, paging, positive, settingsInput } from '@/modules/catalog/dto';

const code = departmentCreate.shape.code;
const timezone = settingsInput.shape.timezone;
const version = z.int().positive();
const semester = z.int().min(1).max(16);
const termStatus = z.enum(['DRAFT', 'ACTIVE', 'CLOSED']);
const offeringStatus = z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']);
const keys = { termId: objectId, programId: objectId };
const filters = { termId: objectId.optional(), programId: objectId.optional() };
const termFields = z.strictObject({
  code,
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  timezone,
  policyId: objectId,
});
export const termCreate = termFields
  .partial({ timezone: true })
  .refine((t) => t.startDate <= t.endDate, {
    path: ['endDate'],
    error: 'The term cannot end before its start date.',
  });
export const term = termFields.extend({ id: objectId, status: termStatus, version });
export const termSearch = paging.extend({
  status: termStatus.optional(),
  sort: z
    .string()
    .regex(/^-?(code|startDate|endDate|status)$/)
    .default('-startDate'),
});
export const advancement = z.strictObject({ programId: objectId, fromSemesterNo: semester });
export const advanced = advancement.extend({ termId: objectId, advanced: z.int().nonnegative() });

export const offeringCreate = z.strictObject({
  ...keys,
  courseId: objectId,
  semesterNo: semester,
  teacherId: objectId,
  section: code,
  capacity: z.int().positive(),
});
export const offeringEdit = offeringCreate
  .pick({ teacherId: true, section: true, capacity: true })
  .partial()
  .refine((p) => Object.keys(p).length > 0);
export const offering = offeringCreate.extend({
  id: objectId,
  departmentId: objectId,
  occupied: z.int().nonnegative(),
  credits: z.int().min(1).max(12),
  status: offeringStatus,
  version,
});
export const offeringSearch = paging.extend({
  ...filters,
  teacherId: objectId.optional(),
  semesterNo: positive.pipe(semester).optional(),
  status: offeringStatus.optional(),
  sort: z
    .string()
    .regex(/^-?(section|semesterNo|capacity|occupied|credits|status)$/)
    .default('section'),
});

const instant = z.iso.datetime({ offset: true }).refine((s) => Number.isFinite(Date.parse(s)));
const windowFields = z.strictObject({ ...keys, opensAt: instant, closesAt: instant });
export const windowWrite = windowFields.refine(
  (w) => Date.parse(w.opensAt) < Date.parse(w.closesAt),
  { path: ['closesAt'], error: 'Closing time must be after opening time.' },
);
export const enrollmentWindow = windowFields.extend({
  id: objectId,
  timezone,
  status: z.enum(['UPCOMING', 'OPEN', 'CLOSED']),
  version,
});
export const windowSearch = paging.omit({ q: true }).extend({
  ...filters,
  sort: z
    .string()
    .regex(/^-?(opensAt|closesAt)$/)
    .default('-opensAt'),
});

export type TermDto = z.infer<typeof term>;
export type OfferingDto = z.infer<typeof offering>;
export type WindowDto = z.infer<typeof enrollmentWindow>;
export type TermSearch = z.infer<typeof termSearch>;
export type OfferingSearch = z.infer<typeof offeringSearch>;
export type WindowSearch = z.infer<typeof windowSearch>;
export type TermCreate = z.infer<typeof termCreate>;
export type OfferingCreate = z.infer<typeof offeringCreate>;
export type OfferingEdit = z.infer<typeof offeringEdit>;
export type Advancement = z.infer<typeof advancement>;
export type WindowWrite = z.infer<typeof windowWrite>;

export const termDefaults = termSearch.parse({});
export const offeringDefaults = offeringSearch.parse({});
export function planningQuery(filters: TermSearch | OfferingSearch, tab?: 'terms' | 'offerings') {
  const params = new URLSearchParams(tab ? { tab } : {});
  for (const [key, value] of Object.entries(filters)) {
    if (
      value === undefined ||
      value === '' ||
      (key === 'page' && value === 1) ||
      (key === 'pageSize' && value === 25)
    )
      continue;
    params.set(key, String(value));
  }
  return `?${params.toString()}`;
}

export const rolloverInput = z.strictObject({ targetTermId: objectId });
export const rolloverResult = z.strictObject({
  id: objectId,
  sourceTermId: objectId,
  copied: z.int().nonnegative(),
});
