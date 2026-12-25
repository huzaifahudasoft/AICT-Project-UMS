import 'server-only';
import type { ClientSession } from 'mongoose';
import { models as db } from '@/lib/db/modelRegistry';
import { AppError } from '@/lib/http/errors';
export { db };
export async function invoice(id: string, session: ClientSession | null = null) {
  const row = await db.invoices.findById(id).session(session);
  if (!row) throw new AppError('NOT_FOUND');
  return row;
}
export async function invoiceTerm(id: string) {
  return String((await invoice(id)).termId);
}
export async function netPaid(id: string, session: ClientSession | null = null) {
  const rows = await db.receipts
    .find({ invoiceId: id, reversedAt: null }, 'amountMinor')
    .session(session)
    .lean();
  const total = rows.reduce((sum, row) => sum + row.amountMinor, 0);
  if (!Number.isSafeInteger(total) || total < 0) throw new AppError('INTERNAL_ERROR');
  return total;
}
