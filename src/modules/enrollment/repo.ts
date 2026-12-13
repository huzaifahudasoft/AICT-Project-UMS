import type { OwnEnrollmentsScope } from './policy';
import type { EnrollmentProjection } from './schema';

export interface EnrollmentRepository {
  ownEnrollments(scope: OwnEnrollmentsScope): Promise<readonly EnrollmentProjection[]>;
}
