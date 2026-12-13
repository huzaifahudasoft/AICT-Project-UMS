import type { DocumentId } from '@/lib/db';

export type AttendanceProjection = Readonly<{
  meetingId: DocumentId;
  date: string;
  status: 'PRESENT' | 'ABSENT';
}>;
