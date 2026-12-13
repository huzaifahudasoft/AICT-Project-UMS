import { guard } from '@/lib/auth/guard';
import { okList, okSingle } from '@/lib/http/envelope';
import { offeringSearch, offeringCreate } from '@/modules/terms/dto';
import { listOfferings, createOffering } from '@/modules/terms/service';

export const runtime = 'nodejs';
export const GET = guard('authenticated', offeringSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await listOfferings(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
export const POST = guard('admin', offeringCreate, async (cmd) =>
  okSingle(await createOffering(cmd), cmd.requestId, 201),
);
