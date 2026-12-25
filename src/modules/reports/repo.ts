import 'server-only';
import type { DocumentId } from '@/lib/db';
import { models as db } from '@/lib/db/modelRegistry';
import type { Principal } from '@/modules/auth/service';
import { visibleTerms } from '@/modules/terms/policy';
import type { LedgerRow, OfferingCount } from './schema';

export function terms(actor: Principal) {
  return db.terms
    .find(visibleTerms(actor), 'code status startDate endDate policyId timezone')
    .sort({ startDate: -1, _id: -1 })
    .lean();
}

export async function header(userId: DocumentId) {
  const own = { userId, readAt: null };
  const [branding, unreadCount, messages] = await Promise.all([
    db.settings.findOne({ key: 'branding' }, 'value').lean(),
    db.notifications.countDocuments(own),
    db.notifications.find(own, 'title createdAt').sort({ createdAt: -1 }).limit(10).lean(),
  ]);
  return { branding: branding?.value as unknown, unreadCount, messages };
}

export async function sections(
  termId: DocumentId,
  scope: { teacherId: DocumentId } | { offeringIds: DocumentId[] } | 'university',
) {
  const filter =
    scope === 'university'
      ? {}
      : 'teacherId' in scope
        ? scope
        : { _id: { $in: scope.offeringIds } };
  const offerings = await db.offerings
    .find(
      { termId, ...filter, status: { $in: ['PUBLISHED', 'ARCHIVED'] } },
      'courseId section occupied capacity credits status',
    )
    .lean();
  const courses = await db.courses
    .find({ _id: { $in: offerings.map((o) => o.courseId) } }, 'code title')
    .lean();
  const byId = new Map(courses.map((course) => [String(course._id), course]));
  return offerings
    .map((o) => {
      const course = byId.get(String(o.courseId));
      if (!course) throw new Error('Missing course');
      return { ...o, code: course.code, title: course.title };
    })
    .sort((a, b) => a.code.localeCompare(b.code) || a.section.localeCompare(b.section));
}

export function registrationCounts(termId: DocumentId) {
  return db.enrollments.aggregate<OfferingCount>([
    { $match: { termId, status: 'ENROLLED' } },
    { $group: { _id: '$offeringId', count: { $sum: 1 } } },
  ]);
}

export function ledger(
  termId: DocumentId,
  scope: { studentId: DocumentId } | { departmentId: DocumentId } | 'university',
) {
  return db.invoices.aggregate<LedgerRow>([
    { $match: { termId, state: 'ISSUED', live: true, ...(scope === 'university' ? {} : scope) } },
    {
      $lookup: {
        from: 'receipts',
        localField: '_id',
        foreignField: 'invoiceId',
        pipeline: [{ $match: { reversedAt: null } }, { $project: { amountMinor: 1 } }],
        as: 'payments',
      },
    },
    {
      $project: {
        voucherNo: 1,
        issuedAt: 1,
        totalMinor: 1,
        collectedMinor: { $sum: '$payments.amountMinor' },
      },
    },
    { $set: { balanceMinor: { $subtract: ['$totalMinor', '$collectedMinor'] } } },
  ]);
}

export async function pendingApprovals(termId: DocumentId | undefined) {
  const [cases, slots, invoices, notices] = await Promise.all([
    db.cases.find({ status: { $in: ['PENDING', 'FORWARDED'] } }, 'subject caseNo createdAt').lean(),
    termId ? db.slots.find({ termId, status: 'DRAFT' }, 'kind effectiveFrom createdAt').lean() : [],
    termId ? db.invoices.find({ termId, state: 'DRAFT', live: true }, 'createdAt').lean() : [],
    db.announcements.find({ status: 'DRAFT' }, 'title createdAt').lean(),
  ]);
  return { cases, slots, invoices, notices };
}

export async function timetable(termId: DocumentId, ids: DocumentId[], includeHistory: boolean) {
  const slots = await db.slots
    .find(
      { termId, offeringId: { $in: ids }, status: includeHistory ? { $ne: 'DRAFT' } : 'PUBLISHED' },
      'kind startMin endMin weekday date effectiveFrom effectiveTo offeringId roomId status',
    )
    .lean();
  const rooms = await db.rooms.find({ _id: { $in: slots.map((s) => s.roomId) } }, 'code').lean();
  return { slots, rooms: new Map(rooms.map((room) => [String(room._id), room.code])) };
}

export async function teaching(termId: DocumentId, ids: DocumentId[], now: Date) {
  const offeringId = { $in: ids };
  const [roster, meetings, published] = await Promise.all([
    db.enrollments.find({ termId, offeringId }, 'offeringId enrolledAt withdrawnAt').lean(),
    db.meetings.find({ offeringId }, 'slotId date').lean(),
    db.results.aggregate<OfferingCount>([
      { $match: { termId, offeringId, current: true, publishedAt: { $lte: now } } },
      { $group: { _id: '$offeringId', count: { $sum: 1 } } },
    ]),
  ]);
  return { roster, meetings, published };
}

export async function studentRecords(studentId: DocumentId, now: Date) {
  const enrolled = await db.enrollments
    .find({ studentId, status: 'ENROLLED' }, 'termId offeringId enrolledAt withdrawnAt')
    .lean();
  const results = await db.results
    .find(
      {
        studentId,
        enrollmentId: { $in: enrolled.map((e) => e._id) },
        current: true,
        publishedAt: { $lte: now.getTime() },
      },
      'termId points credits',
    )
    .lean();
  return { enrolled, results };
}

export async function attendance(enrollmentIds: DocumentId[], offeringIds: DocumentId[]) {
  const entries = await db.attendance
    .find({ enrollmentId: { $in: enrollmentIds } }, 'meetingId enrollmentId status')
    .lean();
  const meetings = await db.meetings
    .find(
      { _id: { $in: entries.map((e) => e.meetingId) }, offeringId: { $in: offeringIds } },
      'slotId offeringId date',
    )
    .lean();
  return { entries, meetings: new Map(meetings.map((m) => [String(m._id), m])) };
}

export function policy(id: DocumentId) {
  return db.policies.findById(id, 'threshold creditCap').lean().orFail();
}

export function enrollmentWindow(termId: DocumentId, programId: DocumentId) {
  return db.windows.findOne({ termId, programId }, 'opensAt closesAt').lean();
}

export function notices(
  departmentId: DocumentId | undefined | null,
  offeringIds: DocumentId[],
  now: Date,
) {
  return db.announcements
    .find(
      {
        status: 'PUBLISHED',
        publishedAt: { $lte: now.getTime() },
        $and: [
          { $or: [{ expiresAt: null }, { expiresAt: { $gt: now.getTime() } }] },
          {
            $or: [
              { audience: 'ALL' },
              { audience: 'ROLE', targetRole: 'STUDENT' },
              ...(departmentId
                ? [{ audience: 'DEPARTMENT' as const, targetId: departmentId }]
                : []),
              { audience: 'OFFERING', targetId: { $in: offeringIds } },
            ],
          },
        ],
      },
      'title body publishedAt',
    )
    .sort({ publishedAt: -1, _id: -1 })
    .limit(10)
    .lean();
}

type Desk = { departmentId: DocumentId; staffId: DocumentId };
const oldest = { createdAt: 1, _id: 1 } as const;
export async function registry({ departmentId }: Desk) {
  const scope = { departmentId, role: 'STUDENT', status: 'ACTIVE' } as const;
  const [count, students] = await Promise.all([
    db.users.countDocuments(scope),
    db.users
      .find(scope, 'fullName rollOrEmpId createdAt')
      .sort({ createdAt: -1, _id: -1 })
      .limit(5)
      .lean(),
  ]);
  return { count, students };
}

export async function calendarDrafts({ departmentId, staffId }: Desk, termId: DocumentId) {
  const ids = await db.offerings.distinct('_id', { departmentId, termId });
  return db.slots
    .find(
      { termId, offeringId: { $in: ids }, authorId: staffId, status: 'DRAFT' },
      'kind effectiveFrom createdAt',
    )
    .sort(oldest)
    .lean();
}

export function feeDrafts({ departmentId, staffId }: Desk, termId: DocumentId) {
  return db.invoices
    .find({ termId, departmentId, creatorId: staffId, state: 'DRAFT', live: true }, 'createdAt')
    .sort(oldest)
    .lean();
}

export function serviceCases({ departmentId, staffId }: Desk) {
  return db.cases
    .find(
      {
        departmentId,
        $or: [
          { assigneeId: staffId, status: { $in: ['PENDING', 'REVIEW', 'FORWARDED'] } },
          { assigneeId: null, status: 'PENDING', type: { $ne: 'COMPLAINT' } },
        ],
      },
      'status caseNo subject assigneeId createdAt',
    )
    .sort(oldest)
    .lean();
}

export function noticeDrafts({ departmentId, staffId }: Desk) {
  return db.announcements
    .find(
      { authorId: staffId, audience: 'DEPARTMENT', targetId: departmentId, status: 'DRAFT' },
      'title createdAt',
    )
    .sort(oldest)
    .lean();
}
