import type { DocumentId } from '@/lib/db';
import { baseSchema, instant, localDate, namedIndex, oneOf, ref } from '@/lib/db/baseSchema';

export const meetingSchema = baseSchema('meetings', {
  offeringId: ref('offerings'),
  slotId: ref('slots'),
  date: localDate,
  teacherId: ref('users'),
  submittedAt: instant,
  reason: String,
});
namedIndex(meetingSchema, { slotId: 1, date: 1 }, { unique: true });
namedIndex(meetingSchema, { offeringId: 1, date: 1 });

export const attendanceSchema = baseSchema('attendance', {
  meetingId: ref('meetings'),
  enrollmentId: ref('enrollments'),
  status: oneOf(['PRESENT', 'ABSENT']),
});
namedIndex(attendanceSchema, { meetingId: 1, enrollmentId: 1 }, { unique: true });
namedIndex(attendanceSchema, { enrollmentId: 1, status: 1 });

export type AttendanceProjection = Readonly<{
  meetingId: DocumentId;
  date: string;
  status: 'PRESENT' | 'ABSENT';
}>;
