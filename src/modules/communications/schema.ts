import { Schema } from 'mongoose';
import { roles } from '@/lib/auth';
import type { DocumentId } from '@/lib/db';
import {
  baseSchema,
  instant,
  integer,
  namedIndex,
  objectId,
  oneOf,
  ref,
  text,
} from '@/lib/db/baseSchema';

export const announcementSchema = baseSchema('announcements', {
  authorId: ref('users'),
  title: text,
  body: text,
  audience: oneOf(['ALL', 'ROLE', 'DEPARTMENT', 'PROGRAM', 'OFFERING']),
  targetId: Schema.Types.ObjectId,
  targetRole: { type: String, enum: roles },
  expiresAt: Date,
  publishedAt: Date,
  status: oneOf(['DRAFT', 'PUBLISHED', 'WITHDRAWN']),
});
namedIndex(announcementSchema, { status: 1, publishedAt: -1 });
namedIndex(announcementSchema, { audience: 1, targetId: 1 });

export const notificationSchema = baseSchema('notifications', {
  userId: ref('users'),
  eventKey: text,
  kind: text,
  title: text,
  resourceType: text,
  resourceId: objectId,
  readAt: Date,
});
namedIndex(notificationSchema, { userId: 1, eventKey: 1 }, { unique: true });
namedIndex(notificationSchema, { userId: 1, readAt: 1, createdAt: -1 });

export const outboxSchema = baseSchema('outbox', {
  eventKey: text,
  kind: text,
  resourceId: objectId,
  recipientIds: {
    type: [ref('users')],
    required: true,
    default: undefined,
    castNonArrays: false,
    validate: (ids: DocumentId[]) => new Set(ids.map(String)).size === ids.length,
  },
  state: oneOf(['PENDING', 'PROCESSING', 'COMPLETED', 'DEAD']),
  attempts: integer(0),
  nextRunAt: instant,
  leaseUntil: Date,
  leaseOwner: String,
  lastErrorCode: String,
});
namedIndex(outboxSchema, { eventKey: 1 }, { unique: true });
namedIndex(outboxSchema, { state: 1, nextRunAt: 1 });

export type InboxProjection = Readonly<{
  _id: DocumentId;
  title: string;
  createdAt: Date;
  readAt?: Date;
}>;
