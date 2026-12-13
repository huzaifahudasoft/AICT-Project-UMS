import type { OwnGrantsScope } from './policy';
import type { GrantsProjection } from './schema';

export interface StaffRepository {
  ownGrants(scope: OwnGrantsScope): Promise<GrantsProjection | null>;
}
