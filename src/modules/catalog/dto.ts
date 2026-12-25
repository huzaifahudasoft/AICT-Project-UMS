import { Decimal } from 'decimal.js';
import { z } from 'zod';
import { objectId } from '@/modules/auth/dto';

const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9./_-]{0,63}$/, 'Use letters, numbers, dots, dashes, / or _.');
const plain = (limit: number) =>
  z
    .string()
    .trim()
    .min(1, 'Enter a value.')
    .max(limit)
    .refine(
      (value) =>
        !/[<>\p{Cc}]|(?:javascript|vbscript|data)\s*:|\bon[a-z]+\s*=|\b(?:expression|eval)\s*\(/iu.test(
          value,
        ),
      'Use plain text only.',
    );
const status = z.enum(['ACTIVE', 'ARCHIVED']);
const version = z.int().positive();
const active = z.literal('ACTIVE').default('ACTIVE');
const nonEmpty = (row: object) => Object.keys(row).length > 0;
const record = { id: objectId, status, version };

export const departmentCreate = z.strictObject({ code, name: plain(120), status: active });
export const programCreate = departmentCreate.extend({
  departmentId: objectId,
  totalSemesters: z.int().min(1).max(16),
});
export const roomCreate = z.strictObject({
  code,
  building: plain(120),
  capacity: z.int().positive(),
  status: active,
});
const roomEdit = roomCreate
  .extend({ status })
  .partial()
  .extend({ id: objectId, version: version.optional() })
  .refine((row) => Object.keys(row).some((key) => key !== 'id' && key !== 'version'));
export const roomWrite = z.union([roomCreate, roomEdit]);
export const courseCreate = z.strictObject({
  code,
  title: plain(160),
  departmentId: objectId,
  creditHours: z.int().min(1).max(12),
  status: active,
});
export const courseEdit = courseCreate.extend({ status }).partial().refine(nonEmpty);
export const department = departmentCreate.extend(record);
export const program = programCreate.extend(record);
export const room = roomCreate.extend(record);
export const dependentCounts = z.strictObject({
  offerings: z.int().nonnegative(),
  enrollments: z.int().nonnegative(),
});
export const course = courseCreate.extend({
  ...record,
  dependentCounts: dependentCounts.optional(),
});
export const adminRecord = z.union([department, program, room, course.required()]);
export const resources = ['departments', 'programs', 'rooms', 'courses'] as const;
export type Resource = (typeof resources)[number];
export type CatalogRow = z.infer<typeof adminRecord>;
export type Department = z.infer<typeof department>;
export type CourseDto = z.infer<typeof course>;
export type Counts = z.infer<typeof dependentCounts>;

export const positive = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.int().positive());
export const paging = z.strictObject({
  q: z.string().trim().max(100).default(''),
  page: positive.pipe(z.number().max(1_000_000)).default(1),
  pageSize: positive.pipe(z.number().max(100)).default(25),
});
function sortBy(...fields: string[]) {
  return z
    .string()
    .refine((s) => ['code', ...fields].includes(s.replace(/^-/, '')), 'Invalid sort field.')
    .default('code');
}
const scoped = { departmentId: objectId.optional(), status: status.optional() };
export const searches = {
  departments: paging.extend({ status: status.optional(), sort: sortBy('name', 'status') }),
  programs: paging.extend({ ...scoped, sort: sortBy('name', 'totalSemesters', 'status') }),
  rooms: paging.extend({
    building: plain(120).optional(),
    minCapacity: positive.optional(),
    sort: sortBy('building', 'capacity'),
  }),
  courses: paging.extend({ ...scoped, sort: sortBy('title', 'creditHours', 'status') }),
};
export type CatalogSearch = z.infer<typeof searches.courses> &
  Partial<z.infer<typeof searches.rooms>>;
export const policySearch = paging.extend({
  sort: sortBy('revision', 'creditCap', 'threshold').default('-revision'),
});
export type Paging = z.infer<typeof policySearch>;

const numeric = z.union([z.string().trim(), z.number().transform(String)]);
const percent = numeric.pipe(
  z.string().refine((n) => /^\d{1,3}(?:\.\d{1,30})?$/.test(n) && new Decimal(n).lte(100), {
    error: 'Enter a percentage from 0 to 100.',
    abort: true,
  }),
);
const band = z.strictObject({
  min: percent,
  letter: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^(?:[A-E][+−-]?|F)$/, 'Use a letter grade such as A, B+ or F.'),
  points: numeric
    .pipe(z.string().regex(/^(?:[0-3](?:\.\d{1,2})?|4(?:\.0{1,2})?)$/, 'Use 0.00 to 4.00.'))
    .transform((value) => new Decimal(value).toFixed(2)),
});
export const policyCreate = z.strictObject({
  code,
  threshold: percent.refine((value) => new Decimal(value).gte(1), 'Threshold must be at least 1.'),
  creditCap: z.int().min(1).max(30),
  qaMinimum: z.int().min(5),
  bands: z
    .array(band)
    .min(1, 'Add at least one band.')
    .max(16)
    .refine((bands) => {
      const letters = new Set(bands.map((b) => b.letter.replace('−', '-')));
      return (
        letters.size === bands.length &&
        bands.every((b, i) => {
          const next = bands[i + 1];
          return next ? new Decimal(b.min).gt(next.min) : new Decimal(b.min).isZero();
        })
      );
    }, 'Use distinct grades and strictly decreasing minimums ending at 0.'),
});
export const policy = policyCreate.extend({
  id: objectId,
  revision: z.int().positive(),
  active: z.boolean(),
});
export type Policy = z.infer<typeof policy>;

const timezone = z
  .string()
  .trim()
  .max(100)
  .refine((value) => {
    if (!/^[A-Za-z][A-Za-z0-9_/+.-]*$/.test(value)) return false;
    try {
      return Boolean(new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone);
    } catch {
      return false;
    }
  }, 'Enter an IANA time zone, for example Asia/Karachi.');
const contact = z.strictObject({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .pipe(z.email('Enter a valid email address.').or(z.literal(''))),
  phone: z
    .string()
    .trim()
    .max(32)
    .regex(/^(?:[\d()+ .-]*\d[\d()+ .-]*)?$/, 'Enter a phone number.'),
  address: plain(300).or(z.literal('')),
});
export const settingsInput = z.strictObject({
  branding: plain(120),
  accentColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Use a six-digit hex color.')
    .optional(),
  timezone,
  serviceCategories: z.array(plain(100)).min(1, 'Add a service category.').max(100),
  contact,
});
export const settingsPatch = settingsInput
  .partial()
  .extend({ contact: contact.partial().refine(nonEmpty).optional() })
  .refine(nonEmpty);
export const settings = settingsInput.extend({ version });
export type Settings = z.infer<typeof settings>;
export type SettingsPatch = z.infer<typeof settingsPatch>;

export const initialSearch: CatalogSearch = searches.courses.parse({});
export function catalogQuery(filters: CatalogSearch, tab?: Resource) {
  const params = new URLSearchParams();
  if (tab && tab !== 'departments') params.set('tab', tab);
  for (const key of [
    'page',
    'pageSize',
    'sort',
    'q',
    'departmentId',
    'status',
    'building',
    'minCapacity',
  ] as const) {
    const value = filters[key];
    if (value !== undefined && value !== initialSearch[key]) params.set(key, String(value));
  }
  return params.size ? `?${params.toString()}` : '';
}
