import { guard } from '@/lib/auth/guard';
import { okList, okSingle } from '@/lib/http/envelope';
import { policyCreate, policySearch } from '@/modules/catalog/dto';
import { createPolicy, listPolicies } from '@/modules/catalog/service';

export const runtime = 'nodejs';
export const GET = guard('authenticated', policySearch, async ({ actor, input, requestId }) => {
  const { data, total } = await listPolicies(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
export const POST = guard('admin', policyCreate, async ({ actor, input, requestId }) =>
  okSingle(await createPolicy(actor, input, requestId), requestId, 201),
);
