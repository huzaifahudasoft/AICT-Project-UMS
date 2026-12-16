import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty, objectId } from '@/modules/auth/dto';
import { getStudentTranscript } from '@/modules/results/service';
export const runtime = 'nodejs';
export function GET(
  request: Request,
  { params }: RouteContext<'/api/v1/results/transcript/[studentId]'>,
) {
  return guard('authenticated', empty, async ({ actor, requestId }) =>
    okSingle(
      await getStudentTranscript(actor, objectId.parse((await params).studentId)),
      requestId,
    ),
  )(request);
}
