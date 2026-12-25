import type { DocumentId } from '@/lib/db';
import {
  baseSchema,
  decimal,
  integer,
  items,
  namedIndex,
  oneOf,
  ref,
  text,
} from '@/lib/db/baseSchema';

export const assessmentItem = {
  key: text,
  group: oneOf(['QUIZ', 'ASSIGNMENT', 'MIDTERM', 'FINAL']),
  name: text,
  maximum: decimal({ positive: true }),
  weight: decimal({ positive: true, max: 100 }),
} as const;

export const planSchema = baseSchema('plans', {
  offeringId: ref('offerings'),
  items: items(assessmentItem),
  status: oneOf(['DRAFT', 'LOCKED', 'PUBLISHED']),
  publicationNo: integer(0),
  reopenReason: String,
});
namedIndex(planSchema, { offeringId: 1 }, { unique: true });

export const markSchema = baseSchema('marks', {
  offeringId: ref('offerings'),
  enrollmentId: ref('enrollments'),
  itemKey: text,
  score: decimal(),
  markedBy: ref('users'),
});
namedIndex(markSchema, { enrollmentId: 1, itemKey: 1 }, { unique: true });
namedIndex(markSchema, { offeringId: 1, itemKey: 1 });

export type PlanProjection = Readonly<{
  offeringId: DocumentId;
  publicationNo: number;
  version: number;
}>;
