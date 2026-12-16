import { guard } from '@/lib/auth/guard';
import { okList } from '@/lib/http/envelope';
import { invoiceSearch } from '@/modules/finance/dto';
import { listInvoices } from '@/modules/finance/service';
export const runtime = 'nodejs';
export const GET = guard('authenticated', invoiceSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await listInvoices(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
