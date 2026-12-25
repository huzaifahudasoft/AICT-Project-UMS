import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { dashboardQuery } from '@/modules/reports/dto';
import { getDashboard } from '@/modules/reports/service';

export const runtime = 'nodejs';
export const GET = guard('authenticated', dashboardQuery, async ({ actor, input, requestId }) =>
  okSingle(await getDashboard(actor, input.termId), requestId),
);
