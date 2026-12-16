import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { objectId } from '@/modules/auth/dto';
import { publishRequest } from '@/modules/results/dto';
import { publishOfferingResults } from '@/modules/results/service';
export const runtime = 'nodejs';
export function POST(
  request: Request,
  { params }: RouteContext<'/api/v1/offerings/[id]/results/publish'>,
) {
  return guard('authenticated', publishRequest, async (cmd) => {
    const { data, meta } = await publishOfferingResults(
      cmd,
      objectId.parse((await params).id),
      request.headers.get('Idempotency-Key'),
    );
    const response = okSingle(data, meta.requestId);
    response.headers.set('X-Request-Id', cmd.requestId);
    return response;
  })(request);
}
