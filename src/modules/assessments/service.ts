import type { Actor } from '@/lib/auth';
import type { PlanSummaryDto } from './dto';

export interface AssessmentService {
  assignedPlan(actor: Actor<'TEACHER'>, offeringId: string): Promise<PlanSummaryDto | null>;
}
