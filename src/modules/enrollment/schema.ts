import type { DocumentId } from '@/lib/db';

export type EnrollmentProjection = Readonly<{
  _id: DocumentId;
  offeringId: DocumentId;
  enrolledAt: Date;
  withdrawnAt?: Date;
}>;
