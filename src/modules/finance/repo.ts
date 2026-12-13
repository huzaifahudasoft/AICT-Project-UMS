import type { OwnInvoiceScope } from './policy';
import type { IssuedInvoiceProjection } from './schema';

export interface FinanceRepository {
  ownIssuedInvoice(scope: OwnInvoiceScope): Promise<IssuedInvoiceProjection | null>;
}
