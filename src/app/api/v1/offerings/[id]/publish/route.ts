import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty } from '@/modules/auth/dto';
import { publishOffering } from '@/modules/terms/service';

export const runtime = 'nodejs';
export const POST = adminAction(empty, async (cmd, id) =>
  okSingle(await publishOffering(cmd, id), cmd.requestId),
);
