import type { DocumentId } from '@/lib/db';
import { baseSchema, instant, integer, namedIndex, ref } from '@/lib/db/baseSchema';

export const sessionSchema = baseSchema('sessions', {
  userId: ref('users'),
  tokenHash: { type: String, required: true, select: false },
  authVersion: integer(),
  expiresAt: instant,
  lastSeenAt: instant,
});
namedIndex(sessionSchema, { userId: 1 });
namedIndex(sessionSchema, { tokenHash: 1 }, { unique: true });
namedIndex(sessionSchema, { expiresAt: 1 }, { expireAfterSeconds: 0 });

export type SessionProjection = Readonly<{
  userId: DocumentId;
  authVersion: number;
  expiresAt: Date;
}>;
