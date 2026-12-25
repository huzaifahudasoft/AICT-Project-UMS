import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { userEdit } from '@/modules/users/dto';
import { editUser } from '@/modules/users/service';

export const runtime = 'nodejs';
export const PATCH = adminAction(userEdit, async ({ actor, input, version, requestId }, id) =>
  okSingle(await editUser(actor, id, input, version, requestId), requestId),
);
