import type { DocumentId } from '@/lib/db';

export type InboxProjection = Readonly<{
  _id: DocumentId;
  title: string;
  createdAt: Date;
  readAt?: Date;
}>;
