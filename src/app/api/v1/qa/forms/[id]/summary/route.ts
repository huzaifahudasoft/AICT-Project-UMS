import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty, objectId } from '@/modules/auth/dto';
import { getQaSummary } from '@/modules/qa/service';
export const runtime = 'nodejs';
export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return guard('authenticated', empty, async ({ actor, requestId }) =>
    okSingle(await getQaSummary(actor, objectId.parse((await context.params).id)), requestId),
  )(request);
}
