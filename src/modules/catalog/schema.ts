import { Schema } from 'mongoose';
import { z } from 'zod';
import type { DocumentId } from '@/lib/db';
import {
  baseSchema,
  code,
  decimal,
  integer,
  isTimeZone,
  items,
  namedIndex,
  oneOf,
  ref,
  text,
} from '@/lib/db/baseSchema';

const status = oneOf(['ACTIVE', 'ARCHIVED']);

export const departmentSchema = baseSchema('departments', { code, name: text, status });
namedIndex(departmentSchema, { code: 1 }, { unique: true });

export const programSchema = baseSchema('programs', {
  departmentId: ref('departments'),
  code,
  name: text,
  totalSemesters: integer(),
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
namedIndex(courseSchema, { code: 1 }, { unique: true });
namedIndex(courseSchema, { departmentId: 1, status: 1 });

const label = z.string().trim().min(1);
const settingValues = {
  branding: label.or(z.record(label, label)),
  timezone: label.refine(isTimeZone),
  serviceCategories: z.array(label),
  contact: z.record(label, label),
};

export const settingSchema = baseSchema('settings', {
  key: oneOf(['branding', 'timezone', 'serviceCategories', 'contact']),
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
  creditCap: integer(),
  bands: items({ min: decimal({ max: 100 }), letter: code, points: decimal() }),
  qaMinimum: integer(5),
});
namedIndex(policySchema, { code: 1, revision: 1 }, { unique: true });

export type CourseProjection = Readonly<{
  _id: DocumentId;
  code: string;
  title: string;
  creditHours: number;
}>;
