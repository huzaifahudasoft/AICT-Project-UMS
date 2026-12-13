import type { DocumentId } from '@/lib/db';

export type PublicEventProjection = Readonly<{
  caseId: DocumentId;
  stage: string;
  text: string;
  createdAt: Date;
}>;
