import { guard } from '@/lib/auth/guard';
import { okList } from '@/lib/http/envelope';
import { registrySearch } from '@/modules/staff/dto';
import { searchRegistryStudents } from '@/modules/staff/service';

export const runtime = 'nodejs';
export const GET = guard('authenticated', registrySearch, async ({ actor, input, requestId }) => {
  const { data, total } = await searchRegistryStudents(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
