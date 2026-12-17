import type { DocumentId } from '@/lib/db';
import {
  baseSchema,
  code,
  integer,
  isTimeZone,
  localDate,
  namedIndex,
  oneOf,
  optionalRef,
  ref,
  text,
  timeWindow,
} from '@/lib/db/baseSchema';

export const termSchema = baseSchema('terms', {
  code,
  startDate: localDate,
  endDate: localDate,
  timezone: { ...text, validate: isTimeZone },
  policyId: ref('policies'),
  status: oneOf(['DRAFT', 'ACTIVE', 'CLOSED']),
  closedAt: Date,
  closedBy: optionalRef('users'),
});
termSchema.path('endDate').validate(function (this: { startDate: string }, end: string) {
  return end >= this.startDate;
}, 'Term end precedes its start.');
namedIndex(termSchema, { code: 1 }, { unique: true });
namedIndex(
  termSchema,
  { status: 1 },
  { unique: true, partialFilterExpression: { status: 'ACTIVE' } },
);

export const offeringSchema = baseSchema('offerings', {
  courseId: ref('courses'),
  programId: ref('programs'),
  departmentId: ref('departments'),
  semesterNo: integer(),
  termId: ref('terms'),
  teacherId: ref('users'),
  section: code,
  capacity: integer(),
  occupied: integer(0),
  credits: integer(1, 12),
  status: oneOf(['DRAFT', 'PUBLISHED', 'ARCHIVED']),
});
offeringSchema.path('occupied').validate(function (this: { capacity: number }, occupied: number) {
  return occupied <= this.capacity;
}, 'Occupancy exceeds capacity.');
namedIndex(offeringSchema, { termId: 1, courseId: 1, programId: 1, section: 1 }, { unique: true });
namedIndex(offeringSchema, { teacherId: 1, termId: 1 });

export const windowSchema = baseSchema('windows', {
  termId: ref('terms'),
  programId: ref('programs'),
  ...timeWindow,
});
namedIndex(windowSchema, { termId: 1, programId: 1 }, { unique: true });

export type WindowProjection = Readonly<{
  termId: DocumentId;
  opensAt: Date;
  closesAt: Date;
}>;
