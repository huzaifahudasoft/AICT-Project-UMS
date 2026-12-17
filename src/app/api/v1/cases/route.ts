import { guard } from '@/lib/auth/guard';
import { okList, okSingle } from '@/lib/http/envelope';
import { caseSearch, createInput } from '@/modules/cases/dto';
import { createCase, listCases } from '@/modules/cases/service';
export const runtime = 'nodejs';
export const GET = guard('authenticated', caseSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await listCases(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
export const POST = guard('authenticated', createInput, async (cmd) =>
  okSingle(await createCase(cmd), cmd.requestId, 201),
);
