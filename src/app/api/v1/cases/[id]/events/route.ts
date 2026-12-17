import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { objectId } from '@/modules/auth/dto';
import { eventInput } from '@/modules/cases/dto';
import { addCaseNote } from '@/modules/cases/service';
export const runtime = 'nodejs';
export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return guard('authenticated', eventInput, async (cmd) =>
    okSingle(await addCaseNote(cmd, objectId.parse((await context.params).id)), cmd.requestId, 201),
  )(request);
}
