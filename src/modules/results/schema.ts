import type { DocumentId, StoredDecimal } from '@/lib/db';
import {
  baseSchema,
  code,
  decimal,
  flag,
  instant,
  integer,
  items,
  namedIndex,
  ref,
} from '@/lib/db/baseSchema';
import { assessmentItem } from '@/modules/assessments/schema';

export const resultSchema = baseSchema('results', {
  enrollmentId: ref('enrollments'),
  offeringId: ref('offerings'),
  studentId: ref('users'),
  termId: ref('terms'),
  publicationNo: integer(),
  items: items({ ...assessmentItem, score: decimal() }),
  total: decimal({ max: 100 }),
  letter: code,
  points: decimal(),
  credits: integer(1, 12),
  policyId: ref('policies'),
  publishedAt: instant,
  current: flag,
});
namedIndex(resultSchema, { enrollmentId: 1, publicationNo: 1 }, { unique: true });
namedIndex(
  resultSchema,
  { enrollmentId: 1 },
  { unique: true, partialFilterExpression: { current: true } },
);
namedIndex(resultSchema, { studentId: 1, termId: 1, current: 1 });

export type PublishedResultProjection = Readonly<{
  enrollmentId: DocumentId;
  publicationNo: number;
  total: StoredDecimal;
  letter: string;
  points: StoredDecimal;
  credits: number;
}>;
