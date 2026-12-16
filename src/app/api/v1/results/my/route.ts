import { guard } from '@/lib/auth/guard';
import { okList } from '@/lib/http/envelope';
import { ownSearch } from '@/modules/results/dto';
import { getMyResults } from '@/modules/results/service';
export const runtime = 'nodejs';
export const GET = guard('authenticated', ownSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await getMyResults(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
