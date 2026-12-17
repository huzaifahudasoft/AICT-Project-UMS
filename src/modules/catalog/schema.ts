import { Schema } from 'mongoose';
import type { DocumentId } from '@/lib/db';
import {
  baseSchema,
  code,
  decimal,
  integer,
  items,
  namedIndex,
  oneOf,
  protectHistory,
  ref,
  text,
} from '@/lib/db/baseSchema';
import { campusTimeZone } from '@/lib/time';
import { settingsInput } from './dto';

const status = oneOf(['ACTIVE', 'ARCHIVED']);

export const departmentSchema = baseSchema('departments', { code, name: text, status });
namedIndex(departmentSchema, { code: 1 }, { unique: true });

export const programSchema = baseSchema('programs', {
  departmentId: ref('departments'),
  code,
  name: text,
  totalSemesters: integer(1, 16),
  status,
});
namedIndex(programSchema, { code: 1 }, { unique: true });
namedIndex(programSchema, { departmentId: 1, status: 1 });

export const roomSchema = baseSchema('rooms', {
  code,
  building: text,
  capacity: integer(),
  status,
});
namedIndex(roomSchema, { code: 1 }, { unique: true });

export const courseSchema = baseSchema('courses', {
  departmentId: ref('departments'),
  code,
  title: text,
  creditHours: integer(1, 12),
  status,
});
protectHistory(courseSchema, 'no-delete');
namedIndex(courseSchema, { code: 1 }, { unique: true });
namedIndex(courseSchema, { departmentId: 1, status: 1 });

export const defaultSettings = settingsInput.parse({
  branding: 'Campus Atlas',
  timezone: campusTimeZone,
  serviceCategories: ['Academic services', 'Student records', 'Facilities'],
  contact: { email: '', phone: '', address: '' },
});

const settingValues = settingsInput.shape;
export const settingSchema = baseSchema('settings', {
  key: oneOf(['branding', 'accentColor', 'timezone', 'serviceCategories', 'contact']),
  value: {
    type: Schema.Types.Mixed,
    required: true,
    validate(this: { key: keyof typeof settingValues }, value: unknown) {
      return (
        Object.hasOwn(settingValues, this.key) && settingValues[this.key].safeParse(value).success
      );
    },
  },
  changedBy: ref('users'),
});
namedIndex(settingSchema, { key: 1 }, { unique: true });

export const policySchema = baseSchema('policies', {
  code,
  revision: integer(),
  threshold: decimal({ max: 100 }),
  creditCap: integer(1, 30),
  bands: items({ min: decimal({ max: 100 }), letter: code, points: decimal({ max: 4 }) }),
  qaMinimum: integer(5),
});
protectHistory(policySchema, 'append-only');
namedIndex(policySchema, { code: 1, revision: 1 }, { unique: true });

export type CourseProjection = Readonly<{
  _id: DocumentId;
  code: string;
  title: string;
  creditHours: number;
}>;
