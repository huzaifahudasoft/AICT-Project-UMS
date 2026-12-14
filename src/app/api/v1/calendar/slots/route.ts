import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { slotCreate } from '@/modules/calendar/dto';
import { createDraftSlot } from '@/modules/calendar/service';

export const runtime = 'nodejs';
export const POST = guard('authenticated', slotCreate, async (cmd) =>
  okSingle(await createDraftSlot(cmd), cmd.requestId, 201),
);
