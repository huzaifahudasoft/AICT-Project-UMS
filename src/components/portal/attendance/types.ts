import { z } from 'zod';
const status = z.enum(['PRESENT', 'ABSENT']);
export const rosterRow = z.object({
  enrollmentId: z.string(),
  studentId: z.string(),
  fullName: z.string(),
  rollOrEmpId: z.string(),
});
export const entry = z.object({ enrollmentId: z.string(), status });
export const meeting = z.object({
  id: z.string(),
  offeringId: z.string(),
  slotId: z.string(),
  date: z.string(),
  version: z.number(),
  submittedAt: z.string().nullable(),
  reason: z.string().nullable(),
  roster: rosterRow.array(),
  entries: entry.array(),
});
export const createdMeeting = meeting.omit({ submittedAt: true, reason: true, entries: true });
export const section = z.object({
  id: z.string(),
  termId: z.string(),
  section: z.string(),
  courseCode: z.string(),
  courseTitle: z.string(),
});
export const report = rosterRow.omit({ studentId: true }).extend({
  studentId: z.string(),
  present: z.number(),
  absent: z.number(),
  totalMeetings: z.number(),
  percentage: z.string().nullable(),
  isShortAttendance: z.boolean(),
  threshold: z.string(),
});
export const own = z.object({
  enrollmentId: z.string(),
  offeringId: z.string(),
  termId: z.string(),
  courseCode: z.string(),
  courseTitle: z.string(),
  section: z.string(),
  present: z.number(),
  absent: z.number(),
  totalMeetings: z.number(),
  percentage: z.string().nullable(),
  isShortAttendance: z.boolean(),
  history: z.array(
    z.object({
      meetingId: z.string(),
      date: z.string(),
      status,
      startMin: z.number().nullable(),
      endMin: z.number().nullable(),
      corrected: z.boolean(),
    }),
  ),
});
export type Meeting = z.infer<typeof meeting>;
export type Section = z.infer<typeof section>;
export type Report = z.infer<typeof report>;
