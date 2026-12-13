import type { DocumentId } from '@/lib/db';

export type RegistrationCountProjection = Readonly<{
  offeringId: DocumentId;
  count: number;
}>;
