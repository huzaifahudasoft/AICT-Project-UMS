import { z } from 'zod';
import { roles, staffGrants } from '@/lib/auth';
import { objectId } from '@/modules/auth/dto';

export const dashboardQuery = z.strictObject({ termId: objectId.optional() });
const count = z.int().nonnegative();
const term = z.strictObject({
  id: objectId,
  code: z.string(),
  status: z.enum(['ACTIVE', 'CLOSED', 'DRAFT']),
  timezone: z.string(),
});
const common = {
  userId: objectId,
  term: term.nullable(),
  today: z.iso.date(),
  generatedAt: z.iso.datetime(),
};
const section = z.strictObject({
  id: objectId,
  code: z.string(),
  title: z.string(),
  section: z.string(),
});
const session = section.extend({
  date: z.iso.date(),
  startMin: count,
  endMin: count,
  room: z.string(),
  kind: z.enum(['CLASS', 'MIDTERM', 'FINAL']),
});
const work = z.strictObject({
  id: objectId,
  title: z.string(),
  reference: z.string(),
  createdAt: z.iso.datetime(),
});
const admin = z.strictObject({
  ...common,
  role: z.literal('ADMIN'),
  activeUsersByRole: z.array(z.strictObject({ role: z.enum(roles), count })),
  liveOfferings: count,
  enrollment: z.array(section.extend({ enrolled: count, capacity: count })),
  fees: z.strictObject({ invoicedMinor: count, collectedMinor: count, outstandingMinor: count }),
  pendingApprovals: count,
  approvals: z.array(work.extend({ kind: z.enum(['CASE', 'SCHEDULE', 'INVOICE', 'NOTICE']) })),
});
const teacher = z.strictObject({
  ...common,
  role: z.literal('TEACHER'),
  todayClasses: session.array(),
  incompleteAttendance: session.array(),
  incompleteAttendanceCount: count,
  publication: z.strictObject({ published: count, total: count }),
  sections: z.array(section.extend({ occupied: count, capacity: count, published: count })),
});
const attendance = section.extend({
  present: count,
  total: count,
  display: z.string(),
  belowThreshold: z.boolean(),
  evidence: z.array(
    z.strictObject({
      date: z.iso.date(),
      startMin: count,
      status: z.enum(['PRESENT', 'ABSENT']),
    }),
  ),
});
const student = z.strictObject({
  ...common,
  role: z.literal('STUDENT'),
  nextClass: session.nullable(),
  enrollmentWindow: z.strictObject({
    status: z.enum(['OPEN', 'CLOSED', 'UPCOMING', 'UNSCHEDULED']),
    opensAt: z.iso.datetime().nullable(),
    closesAt: z.iso.datetime().nullable(),
  }),
  creditLoad: count,
  creditCap: count.nullable(),
  threshold: z.string().nullable(),
  attendance: attendance.array(),
  gpa: z.string(),
  cgpa: z.string(),
  provisional: z.boolean(),
  unpaidMinor: count,
  agenda: session.array(),
  notices: z.array(
    z.strictObject({
      id: objectId,
      title: z.string(),
      body: z.string(),
      publishedAt: z.iso.datetime(),
    }),
  ),
});
const queue = z.strictObject({
  grant: z.enum(staffGrants),
  count,
  items: z.array(
    work.extend({
      next: z.enum(['VIEW', 'CLAIM', 'REVIEW', 'POST', 'AWAITING_ADMIN']),
    }),
  ),
});
const staff = z.strictObject({
  ...common,
  role: z.literal('STAFF'),
  department: z.string().nullable(),
  grants: z.array(z.enum(staffGrants)),
  queues: queue.array(),
});
export const dashboard = z.discriminatedUnion('role', [admin, teacher, student, staff]);
export type DashboardDto = z.infer<typeof dashboard>;
export type TermOption = z.infer<typeof term>;
export type SessionItem = z.infer<typeof session>;
export type Queue = z.infer<typeof queue>;
export type Attendance = z.infer<typeof attendance>;

export const reportKind = z.enum([
  'enrollment',
  'attendance-risk',
  'results-distribution',
  'finance-aging',
  'cases',
  'qa-participation',
]);
export const reportQuery = z
  .strictObject({
    termId: objectId.optional(),
    departmentId: objectId.optional(),
    offeringId: objectId.optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    path: ['to'],
    error: 'End date must follow start date.',
  });
