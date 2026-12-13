import type { AssignedReportScope } from './policy';
import type { RegistrationCountProjection } from './schema';

export interface ReportRepository {
  assignedRegistrationCounts(
    scope: AssignedReportScope,
  ): Promise<readonly RegistrationCountProjection[]>;
}
