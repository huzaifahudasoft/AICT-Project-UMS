import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty } from '@/modules/auth/dto';
import { markAllNotificationsRead } from '@/modules/communications/service';
export const runtime = 'nodejs';
export const POST = guard('authenticated', empty, async ({ actor, requestId }) =>
  okSingle(await markAllNotificationsRead(actor), requestId),
);
