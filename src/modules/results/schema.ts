import type { DocumentId, StoredDecimal } from '@/lib/db';

export type PublishedResultProjection = Readonly<{
  enrollmentId: DocumentId;
  publicationNo: number;
  total: StoredDecimal;
  letter: string;
  points: StoredDecimal;
  credits: number;
}>;
