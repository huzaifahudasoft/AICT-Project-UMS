import { guard } from '@/lib/auth/guard';
import { okList, okSingle } from '@/lib/http/envelope';
import { enrollmentSearch, enrollRequest } from '@/modules/enrollment/dto';
import { enrollStudent, listEnrollments } from '@/modules/enrollment/service';

export const runtime = 'nodejs';
export const GET = guard('authenticated', enrollmentSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await listEnrollments(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
export function POST(request: Request) {
  return guard('authenticated', enrollRequest, async (cmd) => {
    const { data, meta } = await enrollStudent(cmd, request.headers.get('Idempotency-Key'));
    const response = okSingle(data, meta.requestId, 201);
    response.headers.set('X-Request-Id', cmd.requestId);
    return response;
  })(request);
}
