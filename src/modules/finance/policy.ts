// Only an issued invoice belonging to the current student. Balances must come from the ledger.
export type OwnInvoiceScope = Readonly<{
  studentId: string;
  invoiceId: string;
}>;

import { AppError } from '@/lib/http/errors';
import type { Principal } from '@/modules/auth/service';

export function requireFinanceAdmin(actor: Principal) {
  if (actor.user.role !== 'ADMIN') throw new AppError('FORBIDDEN');
}
export function financeDepartment(
  actor: Principal,
  grant: 'finance.draft' | 'finance.post',
  requested?: string,
) {
  if (actor.user.role === 'ADMIN') return requested;
  const departmentId = actor.staff?.departmentId;
  if (
    actor.user.role !== 'STAFF' ||
    !departmentId ||
    !actor.staff?.grants.includes(grant) ||
    !actor.capabilities.includes(grant) ||
    (requested && requested !== departmentId)
  )
    throw new AppError('FORBIDDEN');
  return departmentId;
}
