import type { DocumentId } from '@/lib/db';

export type PlanProjection = Readonly<{
  offeringId: DocumentId;
  publicationNo: number;
  version: number;
}>;
