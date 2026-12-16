export type AttendanceEntryDto = Readonly<{
  meetingId: string;
  date: string;
  status: 'PRESENT' | 'ABSENT';
}>;

import { z } from 'zod';
import { objectId } from '@/modules/auth/dto';

export const createMeetingRequest = z.strictObject({
  offeringId: objectId,
  slotId: objectId,
  date: z.iso.date(),
});

export const saveMeetingRequest = z
  .strictObject({
    version: z.int().positive(),
    reason: z.string().trim().min(1).max(2000).optional(),
    entries: z
      .array(z.strictObject({ enrollmentId: objectId, status: z.enum(['PRESENT', 'ABSENT']) }))
      .min(1),
  })
  .superRefine(({ version, reason, entries }, ctx) => {
    if (version > 1 && !reason)
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'Enter a reason for the correction.',
      });
    if (new Set(entries.map((entry) => entry.enrollmentId)).size !== entries.length)
      ctx.addIssue({
        code: 'custom',
        path: ['entries'],
        message: 'Each student must appear once.',
      });
  });

export type CreateMeetingRequest = z.infer<typeof createMeetingRequest>;
export type SaveMeetingRequest = z.infer<typeof saveMeetingRequest>;
