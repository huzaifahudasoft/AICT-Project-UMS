import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { resetAccess } from '@/modules/users/dto';
import { revokeAccess } from '@/modules/users/service';

export const runtime = 'nodejs';
export const POST = adminAction(resetAccess, async ({ actor, input, requestId }, id) =>
  okSingle(await revokeAccess(actor, id, requestId, input), requestId),
);
