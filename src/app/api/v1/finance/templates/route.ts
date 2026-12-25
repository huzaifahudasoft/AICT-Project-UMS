import { guard } from '@/lib/auth/guard';
import { okList, okSingle } from '@/lib/http/envelope';
import { templateCreate, templateSearch } from '@/modules/finance/dto';
import { createFeeTemplate, listFeeTemplates } from '@/modules/finance/service';
export const runtime = 'nodejs';
export const GET = guard('authenticated', templateSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await listFeeTemplates(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
export const POST = guard('admin', templateCreate, async (cmd) =>
  okSingle(await createFeeTemplate(cmd), cmd.requestId, 201),
);
