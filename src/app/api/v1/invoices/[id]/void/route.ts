import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { invoiceVoid } from '@/modules/finance/dto';
import { voidInvoice } from '@/modules/finance/service';
export const runtime = 'nodejs';
export const POST = adminAction(invoiceVoid, async (cmd, id) =>
  okSingle(await voidInvoice(cmd, id), cmd.requestId),
);
