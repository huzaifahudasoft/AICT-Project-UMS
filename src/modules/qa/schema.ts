import type { UUID } from 'node:crypto';
import type { DocumentId, StoredDecimal } from '@/lib/db';

export type AggregateProjection = Readonly<{
  formId: DocumentId;
  count: number;
  means: Readonly<Record<string, StoredDecimal>>;
}>;

// SDD p. 5 privacy exception: random UUID, no timestamps, actor or participation link.
export type QaAnswer = Readonly<{
  _id: UUID;
  formId: DocumentId;
  ratings: readonly Readonly<{ key: string; value: number }>[];
  version: number;
}>;
