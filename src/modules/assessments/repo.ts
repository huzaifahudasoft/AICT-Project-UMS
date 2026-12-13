import type { AssignedPlanScope } from './policy';
import type { PlanProjection } from './schema';

export interface AssessmentRepository {
  assignedPlan(scope: AssignedPlanScope): Promise<PlanProjection | null>;
}
