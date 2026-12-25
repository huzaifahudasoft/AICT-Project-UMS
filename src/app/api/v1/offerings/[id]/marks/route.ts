import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { marksRequest } from '@/modules/assessments/dto';
import { getOfferingMarksGrid, saveOfferingMarks } from '@/modules/assessments/service';
import { empty, objectId } from '@/modules/auth/dto';
export const runtime = 'nodejs';
export function GET(request: Request, { params }: RouteContext<'/api/v1/offerings/[id]/marks'>) {
  return guard('authenticated', empty, async ({ actor, requestId }) =>
    okSingle(await getOfferingMarksGrid(actor, objectId.parse((await params).id)), requestId),
  )(request);
}
export function PUT(request: Request, { params }: RouteContext<'/api/v1/offerings/[id]/marks'>) {
  return guard('authenticated', marksRequest, async (cmd) =>
    okSingle(await saveOfferingMarks(cmd, objectId.parse((await params).id)), cmd.requestId),
  )(request);
}
