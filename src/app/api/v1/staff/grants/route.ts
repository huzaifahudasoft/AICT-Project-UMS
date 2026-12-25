import { guard } from '@/lib/auth/guard';
import { okList, okSingle } from '@/lib/http/envelope';
import { grantSearch } from '@/modules/staff/dto';
import { getStaffGrants } from '@/modules/staff/service';

export const runtime = 'nodejs';
export const GET = guard('authenticated', grantSearch, async ({ actor, input, requestId }) => {
  const result = await getStaffGrants(actor, input);
  if (result.total === undefined) return okSingle(result.data, requestId);
  return okList(result.data, {
    requestId,
    page: input.page,
    pageSize: input.pageSize,
    total: result.total,
  });
});
