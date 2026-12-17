import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { reportKind, reportQuery } from '@/modules/reports/dto';
import { getReportSummary } from '@/modules/reports/operational';
export const runtime = 'nodejs';
export function GET(request: Request, context: { params: Promise<{ kind: string }> }) {
  return guard('authenticated', reportQuery, async ({ actor, input, requestId }) =>
    okSingle(
      await getReportSummary(actor, reportKind.parse((await context.params).kind), input),
      requestId,
    ),
  )(request);
}
