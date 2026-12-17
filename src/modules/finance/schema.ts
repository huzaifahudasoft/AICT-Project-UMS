import type { DocumentId } from '@/lib/db';
import {
  baseSchema,
  code,
  flag,
  integer,
  items,
  jsonObject,
  localDate,
  namedIndex,
  oneOf,
  optionalRef,
  protectHistory,
  ref,
  text,
} from '@/lib/db/baseSchema';

const feeLine = { label: text, amountMinor: integer() };

export const feeTemplateSchema = baseSchema('feeTemplates', {
  programId: ref('programs'),
  termId: ref('terms'),
  revision: integer(),
  lines: items(feeLine),
});
namedIndex(feeTemplateSchema, { programId: 1, termId: 1, revision: 1 }, { unique: true });

export const invoiceSchema = baseSchema('invoices', {
  studentId: ref('users'),
  termId: ref('terms'),
  departmentId: ref('departments'),
  templateId: ref('feeTemplates'),
  creatorId: ref('users'),
  lines: items(feeLine),
  totalMinor: integer(),
  installments: items({ key: text, dueDate: localDate, amountMinor: integer() }),
  voucherNo: { ...code, required: false },
  issuedAt: Date,
  issuedBy: optionalRef('users'),
  snapshot: { ...jsonObject, required: false },
  state: oneOf(['DRAFT', 'ISSUED', 'VOID']),
  live: flag,
  voidReason: String,
});
namedIndex(
  invoiceSchema,
  { voucherNo: 1 },
  { unique: true, partialFilterExpression: { voucherNo: { $type: 'string' } } },
);
namedIndex(
  invoiceSchema,
  { studentId: 1, termId: 1 },
  { unique: true, partialFilterExpression: { live: true } },
);
namedIndex(invoiceSchema, { departmentId: 1, state: 1 });

export const receiptSchema = baseSchema('receipts', {
  invoiceId: ref('invoices'),
  reference: code,
  amountMinor: integer(),
  paidOn: localDate,
  postedBy: ref('users'),
  sequence: integer(),
  reversedAt: Date,
  reversedBy: optionalRef('users'),
  reason: String,
  reversalReason: String,
});
namedIndex(receiptSchema, { reference: 1 }, { unique: true });
namedIndex(receiptSchema, { invoiceId: 1, sequence: 1 }, { unique: true });
protectHistory(receiptSchema, 'no-delete');

export type IssuedInvoiceProjection = Readonly<{
  _id: DocumentId;
  voucherNo: string;
  totalMinor: number;
}>;
