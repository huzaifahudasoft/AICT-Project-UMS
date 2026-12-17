import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty, objectId } from '@/modules/auth/dto';
import { announcementUpdate } from '@/modules/communications/dto';
import { getAnnouncement, updateAnnouncement } from '@/modules/communications/service';
export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };
export function GET(request: Request, context: Context) {
  return guard('authenticated', empty, async ({ actor, requestId }) =>
    okSingle(await getAnnouncement(actor, objectId.parse((await context.params).id)), requestId),
  )(request);
}
export function PATCH(request: Request, context: Context) {
  return guard('authenticated', announcementUpdate, async (cmd) =>
    okSingle(
      await updateAnnouncement(cmd, objectId.parse((await context.params).id)),
      cmd.requestId,
    ),
  )(request);
}
