import { guard } from '@/lib/auth/guard';
import { okList } from '@/lib/http/envelope';
import { ownSearch } from '@/modules/enrollment/dto';
import { getMyEnrollments } from '@/modules/enrollment/service';

export const runtime = 'nodejs';
export const GET = guard('authenticated', ownSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await getMyEnrollments(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
