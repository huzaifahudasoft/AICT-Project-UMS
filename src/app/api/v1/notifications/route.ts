import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { notificationSearch } from '@/modules/communications/dto';
import { listMyNotifications } from '@/modules/communications/service';
export const runtime = 'nodejs';
export const GET = guard('authenticated', notificationSearch, async ({ actor, input, requestId }) =>
  okSingle(
    { ...(await listMyNotifications(actor, input)), page: input.page, pageSize: input.pageSize },
    requestId,
  ),
);
