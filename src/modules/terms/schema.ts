import type { DocumentId } from '@/lib/db';

export type WindowProjection = Readonly<{
  termId: DocumentId;
  opensAt: Date;
  closesAt: Date;
}>;
