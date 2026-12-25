import { z } from 'zod';
const line = z.object({ label: z.string(), amountMinor: z.number() });
const allocation = z.object({
  key: z.string(),
  dueDate: z.string(),
  amountMinor: z.number(),
  paidMinor: z.number(),
  balanceMinor: z.number(),
  paymentStatus: z.string(),
});
const receipt = z.object({
  id: z.string(),
  reference: z.string(),
  amountMinor: z.number(),
  paidOn: z.string(),
  reversedAt: z.string().nullable(),
  reversalReason: z.string().nullable(),
});
const identity = z.union([
  z.string(),
  z.object({
    name: z.string().optional(),
    code: z.string().optional(),
    rollOrEmpId: z.string().optional(),
  }),
]);
export const invoice = z.object({
  id: z.string(),
  version: z.number(),
  studentId: z.string(),
  termId: z.string(),
  state: z.string(),
  voucherNo: z.string().nullable(),
  totalMinor: z.number(),
  netPaidMinor: z.number(),
  balanceMinor: z.number(),
  paymentStatus: z.string().nullable(),
  overdue: z.boolean(),
  lines: line.array(),
  installmentAllocations: allocation.array(),
  snapshot: z
    .object({ institution: z.string(), student: identity, program: identity, term: identity })
    .nullable()
    .optional(),
  receipts: receipt.array().optional(),
});
export type Invoice = z.infer<typeof invoice>;
export const pkr = (minor: number) =>
  `PKR ${(minor / 100).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
