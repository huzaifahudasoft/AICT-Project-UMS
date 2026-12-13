import { guard, sessionResponse } from '@/lib/auth/guard';
import { changePassword } from '@/modules/auth/dto';
import { replacePassword } from '@/modules/auth/service';

export const runtime = 'nodejs';
export const POST = guard('account', changePassword, async ({ actor, input, requestId }) =>
  sessionResponse(await replacePassword(actor, input, requestId), requestId),
);
