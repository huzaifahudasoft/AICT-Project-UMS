import type { DocumentId } from '@/lib/db';
import {
  baseSchema,
  integer,
  localDate,
  namedIndex,
  oneOf,
  optionalRef,
  ref,
} from '@/lib/db/baseSchema';

export const slotSchema = baseSchema('slots', {
  offeringId: ref('offerings'),
  termId: ref('terms'),
  roomId: ref('rooms'),
  kind: {
    ...oneOf(['CLASS', 'MIDTERM', 'FINAL']),
    validate(this: { weekday?: number; date?: string }, kind: string) {
      return kind === 'CLASS'
        ? this.weekday != null && this.date === undefined
        : this.date != null && this.weekday === undefined;
    },
  },
  weekday: { ...integer(1, 7), required: false },
  date: { ...localDate, required: false },
  startMin: integer(0, 1439),
  endMin: integer(0, 1439),
  effectiveFrom: localDate,
  effectiveTo: localDate,
  replacesId: optionalRef('slots'),
  authorId: ref('users'),
  status: oneOf(['DRAFT', 'PUBLISHED', 'SUPERSEDED', 'CANCELLED']),
});
slotSchema.path('endMin').validate(function (this: { startMin: number }, end: number) {
  return end > this.startMin;
}, 'A slot must end later on the same day.');
slotSchema.path('effectiveTo').validate(function (this: { effectiveFrom: string }, end: string) {
  return end >= this.effectiveFrom;
}, 'Invalid effective range.');
namedIndex(slotSchema, { termId: 1, status: 1, roomId: 1 });
namedIndex(slotSchema, { offeringId: 1, status: 1 });

export type WeeklyClassProjection = Readonly<{
  offeringId: DocumentId;
  roomId: DocumentId;
  weekday: number;
  startMin: number;
  endMin: number;
}>;
