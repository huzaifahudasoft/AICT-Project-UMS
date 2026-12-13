import { guard } from '@/lib/auth/guard';
import { okList, okSingle } from '@/lib/http/envelope';
import { windowSearch, windowWrite } from '@/modules/terms/dto';
import { listWindows, upsertWindow } from '@/modules/terms/service';

export const runtime = 'nodejs';
export const GET = guard('authenticated', windowSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await listWindows(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
export const POST = guard('admin', windowWrite, async (cmd) => {
  const { data, created } = await upsertWindow(cmd);
  return okSingle(data, cmd.requestId, created ? 201 : 200);
});
