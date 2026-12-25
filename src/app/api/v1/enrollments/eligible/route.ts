import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty } from '@/modules/auth/dto';
import { getEligibleOfferings } from '@/modules/enrollment/service';

export const runtime = 'nodejs';
export const GET = guard('authenticated', empty, async ({ actor, requestId }) =>
  okSingle(await getEligibleOfferings(actor), requestId),
);
