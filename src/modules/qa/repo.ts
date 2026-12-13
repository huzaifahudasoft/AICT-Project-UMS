import type { ClosedFormScope } from './policy';
import type { AggregateProjection } from './schema';

export interface QaRepository {
  closedFormSummary(scope: ClosedFormScope): Promise<AggregateProjection | null>;
}
