import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty } from '@/modules/auth/dto';
import { termReadiness } from '@/modules/terms/service';

export const runtime = 'nodejs';
export const GET = adminAction(empty, async ({ actor, requestId }, id) =>
  okSingle(await termReadiness(actor, id), requestId),
);
