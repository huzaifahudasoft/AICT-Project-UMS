import { guard } from '@/lib/auth/guard';
import { okList, okSingle } from '@/lib/http/envelope';
import { termSearch, termCreate } from '@/modules/terms/dto';
import { listTerms, createTerm } from '@/modules/terms/service';

export const runtime = 'nodejs';
export const GET = guard('authenticated', termSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await listTerms(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
export const POST = guard('admin', termCreate, async (cmd) =>
  okSingle(await createTerm(cmd), cmd.requestId, 201),
);
