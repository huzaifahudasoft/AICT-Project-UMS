import type { Actor } from '@/lib/auth';
import type { AuditEntryDto } from './dto';

export interface AuditService {
  entityHistory(
    actor: Actor<'ADMIN'>,
    entity: string,
    entityId: string,
  ): Promise<readonly AuditEntryDto[]>;
}
