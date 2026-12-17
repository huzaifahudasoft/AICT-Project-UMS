import { adminAction, guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty, objectId } from '@/modules/auth/dto';
import { formUpdate } from '@/modules/qa/dto';
import { getQaForm, updateQaForm } from '@/modules/qa/service';
export const runtime = 'nodejs';
export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return guard('authenticated', empty, async ({ actor, requestId }) =>
    okSingle(await getQaForm(actor, objectId.parse((await context.params).id)), requestId),
  )(request);
}
export const PATCH = adminAction(formUpdate, async (cmd, id) =>
  okSingle(await updateQaForm(cmd, id), cmd.requestId),
);
