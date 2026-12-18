import { z } from 'zod';
import { objectId } from '@/modules/auth/dto';
import { paging } from '@/modules/catalog/dto';

const status = z.enum(['DRAFT', 'PUBLISHED', 'SUPERSEDED', 'CANCELLED']);
const minute = z.int().min(0).max(1439);
const weekday = z.int().min(1).max(7);
const date = z.iso.date();
const range = { effectiveFrom: date, effectiveTo: date };
const base = { offeringId: objectId, roomId: objectId, startMin: minute, endMin: minute };
const weekly = z.strictObject({ ...base, kind: z.literal('CLASS'), weekday, ...range });
const exam = z.strictObject({ ...base, kind: z.enum(['MIDTERM', 'FINAL']), date });

export const slotRequest = z
  .discriminatedUnion('kind', [weekly, exam])
  .refine((s) => s.startMin < s.endMin, {
    path: ['endMin'],
    error: 'End time must be later on the same day.',
  })
  .refine((s) => s.kind !== 'CLASS' || s.effectiveFrom <= s.effectiveTo, {
    path: ['effectiveTo'],
    error: 'The effective range cannot run backwards.',
  });

export const slotCreate = slotRequest.transform((s) =>
  s.kind === 'CLASS' ? s : { ...s, effectiveFrom: s.date, effectiveTo: s.date },
);

export const slotEdit = z
  .strictObject({ ...base, ...range, weekday, date, kind: z.enum(['CLASS', 'MIDTERM', 'FINAL']) })
  .partial()
  .refine((s) => Object.keys(s).length > 0);

const metadata = {
  id: objectId,
  termId: objectId,
  teacherId: objectId,
  replacesId: objectId.optional(),
  status,
  version: z.int().positive(),
};
const weeklySlot = weekly.extend(metadata);
const examSlot = exam.extend({ ...range, ...metadata });
export const slot = z.discriminatedUnion('kind', [weeklySlot, examSlot]);
const expanded = { occurrences: z.array(date).min(1) };
export const calendarEntry = z.discriminatedUnion('kind', [
  weeklySlot.extend(expanded),
  examSlot.extend(expanded),
]);
const display = {
  ...expanded,
  courseCode: z.string(),
  courseTitle: z.string(),
  section: z.string(),
  roomCode: z.string(),
  teacherName: z.string().optional(),
};
export const timetableEntry = z.discriminatedUnion('kind', [
  weeklySlot.extend(display),
  examSlot.extend(display),
]);
export const calendarSearch = paging
  .omit({ q: true })
  .extend({
    include: z.literal('labels').optional(),
    termId: objectId.optional(),
    offeringId: objectId.optional(),
    from: date.optional(),
    to: date.optional(),
    status: status.optional(),
    sort: z
      .string()
      .regex(/^-?(date|startMin|kind|status)$/)
      .default('date'),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    path: ['to'],
    error: 'The end date cannot precede the start date.',
  });

export type SlotCreate = z.infer<typeof slotCreate>;
export type SlotEdit = z.infer<typeof slotEdit>;
export type SlotDto = z.infer<typeof slot>;
export type CalendarEntry = z.infer<typeof calendarEntry>;
export type TimetableEntry = z.infer<typeof timetableEntry>;
export type CalendarSearch = z.infer<typeof calendarSearch>;
