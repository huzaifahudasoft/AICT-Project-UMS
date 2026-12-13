import type { OwnResultsScope } from './policy';
import type { PublishedResultProjection } from './schema';

export interface ResultRepository {
  ownPublishedResults(scope: OwnResultsScope): Promise<readonly PublishedResultProjection[]>;
}
