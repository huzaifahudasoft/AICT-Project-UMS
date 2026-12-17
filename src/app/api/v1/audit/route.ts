import { guard } from '@/lib/auth/guard';
import { okList } from '@/lib/http/envelope';
import { auditSearch } from '@/modules/audit/dto';
import { listAuditLogs } from '@/modules/audit/service';
export const runtime = 'nodejs';
export const GET = guard('admin', auditSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await listAuditLogs(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
