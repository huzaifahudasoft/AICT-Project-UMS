import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty, objectId } from '@/modules/auth/dto';
import { publishAnnouncement } from '@/modules/communications/service';
export const runtime = 'nodejs';
export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return guard('authenticated', empty, async (cmd) =>
    okSingle(
      await publishAnnouncement(cmd, objectId.parse((await context.params).id)),
      cmd.requestId,
    ),
  )(request);
}
