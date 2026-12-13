import type { DocumentId } from '@/lib/db';

export type AuditProjection = Readonly<{
  actorId?: DocumentId;
  action: string;
  entity: string;
  requestId: string;
  createdAt: Date;
}>;
