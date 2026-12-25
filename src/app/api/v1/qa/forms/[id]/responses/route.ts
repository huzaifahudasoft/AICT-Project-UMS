import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { objectId } from '@/modules/auth/dto';
import { responseInput } from '@/modules/qa/dto';
import { submitQaResponse } from '@/modules/qa/service';
export const runtime = 'nodejs';
export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return guard('authenticated', responseInput, async (cmd) =>
    okSingle(
      await submitQaResponse(cmd, objectId.parse((await context.params).id)),
      cmd.requestId,
      201,
    ),
  )(request);
}
