import type { DocumentId } from '@/lib/db';

export type OfferingCount = { _id: DocumentId; count: number };
export type LedgerRow = {
  _id: DocumentId;
  voucherNo: string;
  issuedAt: Date;
  totalMinor: number;
  collectedMinor: number;
  balanceMinor: number;
};
export type RosterInterval = {
  _id: DocumentId;
  offeringId: DocumentId;
  enrolledAt: Date;
  withdrawnAt?: Date | null;
};
