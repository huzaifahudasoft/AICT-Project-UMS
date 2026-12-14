import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { objectId } from '@/modules/auth/dto';
import { slotEdit } from '@/modules/calendar/dto';
import { updateDraftSlot } from '@/modules/calendar/service';

export const runtime = 'nodejs';
export function PATCH(request: Request, { params }: RouteContext<'/api/v1/calendar/slots/[id]'>) {
  return guard('authenticated', slotEdit, async (cmd) => {
    const id = objectId.parse((await params).id);
    return okSingle(await updateDraftSlot(cmd, id), cmd.requestId);
  })(request);
}
