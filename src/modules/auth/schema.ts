import type { DocumentId } from '@/lib/db';

export type SessionProjection = Readonly<{
  userId: DocumentId;
  authVersion: number;
  expiresAt: Date;
}>;
