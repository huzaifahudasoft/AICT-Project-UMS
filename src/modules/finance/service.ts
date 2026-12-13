import type { Actor } from '@/lib/auth';
import type { IssuedInvoiceDto } from './dto';

export interface FinanceService {
  ownIssuedInvoice(actor: Actor<'STUDENT'>, invoiceId: string): Promise<IssuedInvoiceDto>;
}
