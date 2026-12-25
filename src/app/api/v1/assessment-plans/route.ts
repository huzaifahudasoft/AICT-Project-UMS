import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { planSearch } from '@/modules/assessments/dto';
import { getAssessmentPlan } from '@/modules/assessments/service';
export const runtime = 'nodejs';
export const GET = guard('authenticated', planSearch, async ({ actor, input, requestId }) =>
  okSingle(await getAssessmentPlan(actor, input.offeringId), requestId),
);
