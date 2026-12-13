import type { DocumentId } from '@/lib/db';

export type IssuedInvoiceProjection = Readonly<{
  _id: DocumentId;
  voucherNo: string;
  totalMinor: number;
}>;
