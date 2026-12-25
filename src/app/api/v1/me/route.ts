import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty } from '@/modules/auth/dto';
import { selfEdit } from '@/modules/users/dto';
import { editProfile, ownProfile } from '@/modules/users/service';

export const runtime = 'nodejs';
export const GET = guard('account', empty, ({ actor, requestId }) =>
  okSingle(ownProfile(actor), requestId),
);
export const PATCH = guard('account', selfEdit, async ({ actor, input, version, requestId }) =>
  okSingle(await editProfile(actor, input, version, requestId), requestId),
);
