import { guard } from '@/lib/auth/guard';
import { okList, okSingle } from '@/lib/http/envelope';
import { createUser, userSearch } from '@/modules/users/dto';
import { listUsers, provision } from '@/modules/users/service';

export const runtime = 'nodejs';
export const GET = guard('admin', userSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await listUsers(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
export const POST = guard('admin', createUser, async ({ actor, input, requestId }) =>
  okSingle(await provision(actor, input, requestId), requestId, 201),
);
