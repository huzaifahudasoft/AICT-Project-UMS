import type { DocumentId } from '@/lib/db';

export type WeeklyClassProjection = Readonly<{
  offeringId: DocumentId;
  roomId: DocumentId;
  weekday: number;
  startMin: number;
  endMin: number;
}>;
