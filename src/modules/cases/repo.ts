import type { OwnCaseScope } from './policy';
import type { PublicEventProjection } from './schema';

export interface CaseRepository {
  ownPublicTimeline(scope: OwnCaseScope): Promise<readonly PublicEventProjection[]>;
}
