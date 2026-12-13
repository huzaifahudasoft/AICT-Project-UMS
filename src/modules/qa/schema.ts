import { randomUUID, type UUID } from 'node:crypto';
import { Schema } from 'mongoose';
import { z } from 'zod';
import type { DocumentId, StoredDecimal } from '@/lib/db';
import {
  baseSchema,
  integer,
  items,
  namedIndex,
  ref,
  schemaOptions,
  text,
  timeWindow,
} from '@/lib/db/baseSchema';

export const qaFormSchema = baseSchema('qaForms', {
  offeringId: ref('offerings'),
  ...timeWindow,
  questions: items({ key: text, label: text }),
  minimum: integer(5),
});
namedIndex(qaFormSchema, { offeringId: 1 }, { unique: true });

export const qaParticipationSchema = baseSchema('qaParticipation', {
  formId: ref('qaForms'),
  studentId: ref('users'),
});
namedIndex(qaParticipationSchema, { formId: 1, studentId: 1 }, { unique: true });

// No timestamp, version, respondent link or generated subdocument IDs.
const uuid = z.uuidv4();
export const qaAnswerSchema = Schema.create(
  {
    _id: {
      type: String,
      required: true,
      default: () => randomUUID(),
      validate: (id: string) => uuid.safeParse(id).success,
    },
    formId: ref('qaForms'),
    ratings: items({ key: text, value: integer(1, 5) }),
  },
  { ...schemaOptions, collection: 'qaAnswers', timestamps: false },
);
namedIndex(qaAnswerSchema, { formId: 1 });

export type AggregateProjection = Readonly<{
  formId: DocumentId;
  count: number;
  means: Readonly<Record<string, StoredDecimal>>;
}>;

export type QaAnswer = Readonly<{
  _id: UUID;
  formId: DocumentId;
  ratings: readonly Readonly<{ key: string; value: number }>[];
}>;
