import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { objectId } from '@/modules/auth/dto';
import { withdrawalRequest } from '@/modules/enrollment/dto';
import { requestWithdrawal } from '@/modules/enrollment/service';

export const runtime = 'nodejs';
export function POST(
  request: Request,
  { params }: RouteContext<'/api/v1/enrollments/[id]/withdrawal'>,
) {
  return guard('authenticated', withdrawalRequest, async (cmd) => {
    const id = objectId.parse((await params).id);
    return okSingle(await requestWithdrawal(cmd, id), cmd.requestId, 201);
  })(request);
}
