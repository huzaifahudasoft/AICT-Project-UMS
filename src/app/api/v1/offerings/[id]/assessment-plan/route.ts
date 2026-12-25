import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { planRequest } from '@/modules/assessments/dto';
import { upsertAssessmentPlan } from '@/modules/assessments/service';
import { objectId } from '@/modules/auth/dto';
export const runtime = 'nodejs';
export function PUT(
  request: Request,
  { params }: RouteContext<'/api/v1/offerings/[id]/assessment-plan'>,
) {
  return guard('authenticated', planRequest, async (cmd) =>
    okSingle(await upsertAssessmentPlan(cmd, objectId.parse((await params).id)), cmd.requestId),
  )(request);
}
