import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { draftCreate } from '@/modules/finance/dto';
import { createInvoiceDraft } from '@/modules/finance/service';
export const runtime = 'nodejs';
export const POST = guard('authenticated', draftCreate, async (cmd) =>
  okSingle(await createInvoiceDraft(cmd), cmd.requestId, 201),
);
