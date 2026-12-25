import { z } from 'zod';
import { roles } from '@/lib/auth';
import { objectId, strongPassword, themes, viewer } from '@/modules/auth/dto';

export const statuses = ['ACTIVE', 'SUSPENDED', 'ARCHIVED'] as const;
const contacts = {
  phone: z
    .string()
    .trim()
    .max(32)
    .regex(/^[\d\s()+.-]*$/, 'Enter a phone number.')
    .optional(),
  address: z.string().trim().max(300).optional(),
};
const fields = {
  fullName: z.string().trim().min(1, 'Enter a full name.').max(120),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address.')),
  rollOrEmpId: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9./_-]{0,63}$/, 'Use letters, numbers, dots, dashes, / or _.'),
  departmentId: objectId.optional(),
  programId: objectId.optional(),
  semesterNo: z.int().min(1).max(100).optional(),
  ...contacts,
};
const nonEmpty = (value: object) => Object.keys(value).length > 0;
export const selfEdit = z
  .strictObject({ ...contacts, theme: z.enum(themes).optional() })
  .refine(nonEmpty);
export const resetAccess = z.strictObject({ temporaryPassword: strongPassword.optional() });
export const createUser = z
  .strictObject({ ...fields, role: z.enum(roles), ...resetAccess.shape })
  .superRefine((data, ctx) => {
    function issue(key: string, message: string) {
      ctx.addIssue({ code: 'custom', path: [key], message });
    }
    if (data.role === 'STUDENT') {
      if (!data.programId) issue('programId', 'Select a program.');
      if (!data.semesterNo) issue('semesterNo', 'Select a semester.');
    } else if (data.programId || data.semesterNo)
      issue('programId', 'Only students have a program and semester.');
    if (data.role === 'STAFF' && !data.departmentId) issue('departmentId', 'Select a department.');
  });
export const userEdit = z
  .strictObject({ ...fields, status: z.enum(statuses) })
  .partial()
  .refine(nonEmpty);
const positive = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.int().positive());
export const userSearch = z.strictObject({
  page: positive.pipe(z.number().max(1_000_000)).default(1),
  pageSize: positive.pipe(z.number().max(100)).default(25),
  q: z.string().trim().max(100).default(''),
  sort: z
    .string()
    .regex(/^-?(fullName|email|rollOrEmpId|role|status|createdAt)$/)
    .default('fullName'),
  role: z.enum(roles).optional(),
  status: z.enum(statuses).optional(),
  departmentId: objectId.optional(),
});

export const directoryEntry = viewer.extend({
  email: z.string(),
  rollOrEmpId: z.string(),
  status: z.enum(statuses),
  departmentId: objectId.nullable(),
  programId: objectId.nullable(),
  semesterNo: z.number().nullable(),
  version: z.number(),
});
export const profile = directoryEntry.extend({
  phone: z.string(),
  address: z.string(),
  capabilities: z.array(z.string()),
});
export const provisioned = z.strictObject({
  user: directoryEntry,
  temporaryPassword: z.string().optional(),
});
export type UserSearch = z.infer<typeof userSearch>;
export type CreateUser = z.infer<typeof createUser>;
export type UserEdit = z.infer<typeof userEdit>;
export type SelfEdit = z.infer<typeof selfEdit>;
export type DirectoryEntry = z.infer<typeof directoryEntry>;
export type ProfileDto = z.infer<typeof profile>;
export type DirectoryOptions = {
  departments: { id: string; code: string; name: string }[];
  programs: {
    id: string;
    departmentId: string;
    code: string;
    name: string;
    totalSemesters: number;
  }[];
};

export const defaultSearch = userSearch.parse({});
export function directoryQuery(filters: UserSearch, includeSearch = false) {
  const params = new URLSearchParams();
  for (const key of ['page', 'pageSize', 'sort', 'role', 'status', 'departmentId'] as const) {
    const value = filters[key];
    if (value !== undefined && value !== defaultSearch[key]) params.set(key, String(value));
  }
  if (includeSearch && filters.q) params.set('q', filters.q);
  return params.size ? `?${params.toString()}` : '';
}
