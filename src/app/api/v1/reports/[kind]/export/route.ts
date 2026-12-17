import { guard } from '@/lib/auth/guard';
import { csvHeaders } from '@/lib/csv';
import { reportKind, reportQuery } from '@/modules/reports/dto';
import { exportReportCsv } from '@/modules/reports/operational';
export const runtime = 'nodejs';
export function GET(request: Request, context: { params: Promise<{ kind: string }> }) {
  return guard('authenticated', reportQuery, async ({ actor, input, requestId }) => {
    const kind = reportKind.parse((await context.params).kind);
    return new Response(await exportReportCsv(actor, kind, input, requestId), {
      headers: { ...csvHeaders(`${kind}.csv`), 'X-Request-Id': requestId },
    });
  })(request);
}
