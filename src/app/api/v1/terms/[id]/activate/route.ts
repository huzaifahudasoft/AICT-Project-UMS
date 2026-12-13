import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty } from '@/modules/auth/dto';
import { activateTerm } from '@/modules/terms/service';

export const runtime = 'nodejs';
export const POST = adminAction(empty, async (cmd, id) =>
  okSingle(await activateTerm(cmd, id), cmd.requestId),
);
