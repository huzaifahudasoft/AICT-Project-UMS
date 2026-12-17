import { guard } from '@/lib/auth/guard';
import { okList, okSingle } from '@/lib/http/envelope';
import { formCreate, formSearch } from '@/modules/qa/dto';
import { createQaForm, listQaForms } from '@/modules/qa/service';
export const runtime = 'nodejs';
export const GET = guard('authenticated', formSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await listQaForms(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
export const POST = guard('admin', formCreate, async (cmd) =>
  okSingle(await createQaForm(cmd), cmd.requestId, 201),
);
