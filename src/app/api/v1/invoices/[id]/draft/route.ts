import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { draftEdit } from '@/modules/finance/dto';
import { updateInvoiceDraft } from '@/modules/finance/service';
export const runtime = 'nodejs';
export const PATCH = adminAction(draftEdit, async (cmd, id) =>
  okSingle(await updateInvoiceDraft(cmd, id), cmd.requestId),
);
