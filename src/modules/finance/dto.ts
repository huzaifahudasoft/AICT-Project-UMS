export type IssuedInvoiceDto = Readonly<{
  id: string;
  voucherNo: string;
  totalMinor: number;
  currency: 'PKR';
}>;

import { z } from 'zod';
import { parseCampusDate } from '@/lib/time';
import { objectId } from '@/modules/auth/dto';
import { paging } from '@/modules/catalog/dto';

const money = z.int().positive().max(Number.MAX_SAFE_INTEGER);
const date = z.string().refine((value) => {
  try {
    parseCampusDate(value);
    return true;
  } catch {
    return false;
  }
}, 'Use a valid YYYY-MM-DD date.');
export const feeLine = z.strictObject({
  label: z.string().trim().min(1).max(200),
  amountMinor: money,
});
export const installment = z.strictObject({
  key: z.string().trim().min(1).max(100),
  dueDate: date,
  amountMinor: money,
});
export const feeLines = z
  .array(feeLine)
  .min(1)
  .refine(
    (lines) => Number.isSafeInteger(lines.reduce((sum, line) => sum + line.amountMinor, 0)),
    'Total exceeds safe integer range.',
  );
export const installmentList = z
  .array(installment)
  .min(1)
  .superRefine((rows, ctx) => {
    const keys = new Set<string>();
    let total = 0;
    rows.forEach((row, i) => {
      if (keys.has(row.key))
        ctx.addIssue({
          code: 'custom',
          path: [i, 'key'],
          message: 'Installment keys must be unique.',
        });
      if (i && row.dueDate <= (rows[i - 1]?.dueDate ?? ''))
        ctx.addIssue({
          code: 'custom',
          path: [i, 'dueDate'],
          message: 'Due dates must strictly increase.',
        });
      keys.add(row.key);
      total += row.amountMinor;
    });
    if (!Number.isSafeInteger(total))
      ctx.addIssue({ code: 'custom', message: 'Total exceeds safe integer range.' });
  });
export const templateSearch = paging.omit({ q: true }).extend({
  programId: objectId.optional(),
  termId: objectId.optional(),
  departmentId: objectId.optional(),
});
export const templateCreate = z.strictObject({
  programId: objectId,
  termId: objectId,
  lines: feeLines,
});
export const draftCreate = z.strictObject({ studentId: objectId, termId: objectId });
export const draftEdit = z
  .strictObject({
    lines: feeLines.optional(),
    installments: installmentList.optional(),
    version: z.int().positive().optional(),
  })
  .refine((v) => !!v.lines || !!v.installments, 'Provide lines or installments.');
export const invoiceIssue = z.strictObject({
  installments: installmentList.optional(),
  version: z.int().positive().optional(),
});
export const invoiceVoid = z.strictObject({ reason: z.string().trim().min(1).max(2000) });
export const invoiceSearch = paging.omit({ q: true }).extend({
  studentId: objectId.optional(),
  termId: objectId.optional(),
  departmentId: objectId.optional(),
  state: z.enum(['DRAFT', 'ISSUED', 'VOID']).optional(),
});
export const receiptPost = z.strictObject({
  reference: z.string().trim().min(1).max(120).toUpperCase(),
  amountMinor: money,
  paidOn: date,
});
export const receiptReverse = z.strictObject({ reason: z.string().trim().min(1).max(2000) });
