import { guard } from '@/lib/auth/guard';
import { okList } from '@/lib/http/envelope';
import { resultsSearch } from '@/modules/results/dto';
import { listPublishedResults } from '@/modules/results/service';
export const runtime = 'nodejs';
export const GET = guard('authenticated', resultsSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await listPublishedResults(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
