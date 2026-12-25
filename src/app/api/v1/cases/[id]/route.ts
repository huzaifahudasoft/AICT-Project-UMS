import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty, objectId } from '@/modules/auth/dto';
import { getCaseDetail } from '@/modules/cases/service';
export const runtime = 'nodejs';
export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return guard('authenticated', empty, async ({ actor, requestId }) =>
    okSingle(await getCaseDetail(actor, objectId.parse((await context.params).id)), requestId),
  )(request);
}
