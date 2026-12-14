import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty } from '@/modules/auth/dto';
import { publishSlot } from '@/modules/calendar/service';

export const runtime = 'nodejs';
export const POST = adminAction(empty, async (cmd, id) =>
  okSingle(await publishSlot(cmd, id), cmd.requestId),
);
