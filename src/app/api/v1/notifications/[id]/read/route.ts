import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty, objectId } from '@/modules/auth/dto';
import { markNotificationRead } from '@/modules/communications/service';
export const runtime = 'nodejs';
export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return guard('authenticated', empty, async ({ actor, requestId }) =>
    okSingle(
      await markNotificationRead(actor, objectId.parse((await context.params).id)),
      requestId,
    ),
  )(request);
}
