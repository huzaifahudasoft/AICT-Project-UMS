import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { slotEdit } from '@/modules/calendar/dto';
import { replaceSlot } from '@/modules/calendar/service';

export const runtime = 'nodejs';
export const POST = adminAction(slotEdit, async (cmd, id) =>
  okSingle(await replaceSlot(cmd, id), cmd.requestId),
);
