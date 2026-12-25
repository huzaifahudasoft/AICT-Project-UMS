import { z } from 'zod';
import { objectId } from '@/modules/auth/dto';
import { paging } from '@/modules/catalog/dto';

export const enrollRequest = z.strictObject({ offeringId: objectId });
export const withdrawalRequest = z.strictObject({
  subject: z.string().trim().min(1, 'Enter a subject.').max(160),
  details: z.string().trim().min(1, 'Explain why you are requesting withdrawal.').max(2000),
});
const status = z.enum(['ENROLLED', 'WITHDRAWN']);
const sort = z.enum(['enrolledAt', '-enrolledAt', 'status', '-status']).default('-enrolledAt');
export const ownSearch = paging.omit({ q: true }).extend({ termId: objectId.optional(), sort });
export const enrollmentSearch = ownSearch.extend({
  studentId: objectId.optional(),
  offeringId: objectId.optional(),
});
export const rosterSearch = paging.extend({
  sort: z
    .string()
    .regex(/^-?(fullName|rollOrEmpId|enrolledAt|status)$/, 'Invalid roster sort.')
    .default('rollOrEmpId'),
});

const credits = z.int().positive();
const count = z.int().nonnegative();
const instant = z.iso.datetime({ offset: true });
const time = {
  startMin: z.int().min(0).max(1439),
  endMin: z.int().min(0).max(1439),
  roomCode: z.string(),
};
const schedule = z.discriminatedUnion('kind', [
  z.strictObject({
    ...time,
    kind: z.literal('CLASS'),
    weekday: z.int().min(1).max(7),
    effectiveFrom: z.iso.date(),
    effectiveTo: z.iso.date(),
  }),
  z.strictObject({ ...time, kind: z.enum(['MIDTERM', 'FINAL']), date: z.iso.date() }),
]);
const section = enrollRequest.extend({
  courseCode: z.string(),
  courseTitle: z.string(),
  section: z.string(),
  teacherName: z.string(),
  credits,
  schedule: schedule.array(),
});
const blockingReason = z.enum([
  'PROGRAM_MISMATCH',
  'SEMESTER_MISMATCH',
  'WINDOW_CLOSED',
  'CAPACITY_REACHED',
  'CREDIT_CAP_EXCEEDED',
  'ALREADY_ENROLLED',
  'DUPLICATE_COURSE',
  'WITHDRAWN_TERM_ATTEMPT',
  'SCHEDULE_CONFLICT',
]);
const eligibleSection = section.extend({
  capacity: z.int().positive(),
  occupied: count,
  remainingSeats: count,
  blockingReasons: blockingReason.array(),
});
export const eligibleOfferings = z.strictObject({
  termId: objectId.nullable(),
  termCode: z.string().nullable(),
  window: z.strictObject({
    status: z.enum(['UPCOMING', 'OPEN', 'CLOSED']),
    opensAt: instant.nullable(),
    closesAt: instant.nullable(),
    timezone: z.string(),
  }),
  currentCredits: count,
  creditCap: credits,
  offerings: eligibleSection.array(),
});
export const confirmedEnrollment = enrollRequest.extend({
  id: objectId,
  courseCode: z.string(),
  credits,
  status: z.literal('ENROLLED'),
});
export const enrollment = enrollRequest.extend({
  id: objectId,
  studentId: objectId,
  termId: objectId,
  courseId: objectId,
  enrolledAt: instant,
  withdrawnAt: instant.optional(),
  status,
});
export const ownEnrollment = enrollment.omit({ studentId: true }).extend({
  ...section.shape,
  termCode: z.string(),
  semesterNo: z.int().positive().optional(),
  termStatus: z.enum(['ACTIVE', 'CLOSED']),
  canRequestWithdrawal: z.boolean(),
  pendingCaseNo: z.string().optional(),
});
export const rosterEntry = z.strictObject({
  enrollmentId: objectId,
  studentId: objectId,
  fullName: z.string(),
  rollOrEmpId: z.string(),
  enrolledAt: instant,
  status,
});
export const withdrawalCase = z.strictObject({
  id: objectId,
  enrollmentId: objectId,
  caseNo: z.string(),
  type: z.literal('WITHDRAWAL'),
  status: z.literal('PENDING'),
  createdAt: instant,
});

export type EnrollRequest = z.infer<typeof enrollRequest>;
export type WithdrawalRequest = z.infer<typeof withdrawalRequest>;
export type EnrollmentSearch = z.infer<typeof enrollmentSearch>;
export type RosterSearch = z.infer<typeof rosterSearch>;
export type Schedule = z.infer<typeof schedule>;
export type BlockingReason = z.infer<typeof blockingReason>;
export type EligibleSection = z.infer<typeof eligibleSection>;
export type EligibleOfferings = z.infer<typeof eligibleOfferings>;
export type ConfirmedEnrollment = z.infer<typeof confirmedEnrollment>;
export type EnrollmentDto = z.infer<typeof enrollment>;
export type OwnEnrollment = z.infer<typeof ownEnrollment>;
export type RosterEntry = z.infer<typeof rosterEntry>;
export type WithdrawalCase = z.infer<typeof withdrawalCase>;
