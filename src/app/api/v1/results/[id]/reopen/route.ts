import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { objectId } from '@/modules/auth/dto';
import { reopenRequest } from '@/modules/results/dto';
import { reopenResultPublication } from '@/modules/results/service';
export const runtime = 'nodejs';
export function POST(request: Request, { params }: RouteContext<'/api/v1/results/[id]/reopen'>) {
  return guard('authenticated', reopenRequest, async (cmd) =>
    okSingle(await reopenResultPublication(cmd, objectId.parse((await params).id)), cmd.requestId),
  )(request);
}
