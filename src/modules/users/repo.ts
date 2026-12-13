import type { OwnProfileScope } from './policy';
import type { ProfileProjection } from './schema';

export interface UserRepository {
  ownProfile(scope: OwnProfileScope): Promise<ProfileProjection | null>;
}
