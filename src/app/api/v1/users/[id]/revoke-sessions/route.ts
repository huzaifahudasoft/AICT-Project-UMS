import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty } from '@/modules/auth/dto';
import { revokeAccess } from '@/modules/users/service';

export const runtime = 'nodejs';
export const POST = adminAction(empty, async ({ actor, requestId }, id) =>
  okSingle(await revokeAccess(actor, id, requestId), requestId),
);
