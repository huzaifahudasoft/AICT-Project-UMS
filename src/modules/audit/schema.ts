import type { DocumentId } from '@/lib/db';
import {
  baseSchema,
  jsonObject,
  namedIndex,
  objectId,
  optionalRef,
  protectHistory,
  text,
} from '@/lib/db/baseSchema';

export const auditSchema = baseSchema('audit', {
  actorId: optionalRef('users'),
  action: text,
  entity: text,
  entityId: objectId,
  requestId: text,
  reason: String,
  sanitizedDiff: jsonObject,
});
namedIndex(auditSchema, { entity: 1, entityId: 1, createdAt: -1 });
namedIndex(auditSchema, { actorId: 1, createdAt: -1 });
protectHistory(auditSchema, 'append-only');

export type AuditProjection = Readonly<{
  actorId?: DocumentId;
  action: string;
  entity: string;
  requestId: string;
  createdAt: Date;
}>;
