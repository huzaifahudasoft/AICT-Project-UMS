import type { SessionLookup } from './policy';
import type { SessionProjection } from './schema';

export interface AuthRepository {
  findSession(scope: SessionLookup): Promise<SessionProjection | null>;
}
