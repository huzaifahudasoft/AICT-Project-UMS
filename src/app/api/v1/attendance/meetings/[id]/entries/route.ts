import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { saveMeetingRequest } from '@/modules/attendance/dto';
import { saveMeetingEntries } from '@/modules/attendance/service';
import { objectId } from '@/modules/auth/dto';
export const runtime = 'nodejs';
export function PUT(
  request: Request,
  { params }: RouteContext<'/api/v1/attendance/meetings/[id]/entries'>,
) {
  return guard('authenticated', saveMeetingRequest, async (cmd) => {
    const id = objectId.parse((await params).id);
    const { data, meta } = await saveMeetingEntries(
      cmd,
      id,
      request.headers.get('Idempotency-Key'),
    );
    const response = okSingle(data, meta.requestId);
    response.headers.set('X-Request-Id', cmd.requestId);
    return response;
  })(request);
}
