import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { objectId } from '@/modules/auth/dto';
import { triageInput } from '@/modules/cases/dto';
import { triageCase } from '@/modules/cases/service';
export const runtime = 'nodejs';
export function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return guard('authenticated', triageInput, async (cmd) =>
    okSingle(await triageCase(cmd, objectId.parse((await context.params).id)), cmd.requestId),
  )(request);
}
