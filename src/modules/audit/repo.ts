import type { AuditScope } from './policy';
import type { AuditProjection } from './schema';

export interface AuditRepository {
  entityHistory(scope: AuditScope): Promise<readonly AuditProjection[]>;
}
