import 'server-only';
import type { ClientSession } from 'mongoose';
import type { DocumentId } from '@/lib/db';
import { models as db } from '@/lib/db/modelRegistry';
import { AppError } from '@/lib/http/errors';
import type { getOffering } from '@/modules/terms/repo';
import type { CalendarSearch, SlotCreate, SlotDto } from './dto';
import type { calendarScope } from './policy';

type Offering = Awaited<ReturnType<typeof getOffering>>;
type Scope = ReturnType<typeof calendarScope>;

async function studentOfferings(student: NonNullable<Scope['student']>, query: CalendarSearch) {
  const { termId, offeringId } = query;
  const { _id: studentId, programId, semesterNo } = student;
  const own = await db.enrollments.distinct('offeringId', {
    studentId,
    status: 'ENROLLED',
    ...(termId && { termId }),
    ...(offeringId && { offeringId }),
  });
  if (!offeringId || own.length || !programId || !semesterNo) return own;
  const detail = await db.offerings
    .findOne(
      {
        _id: offeringId,
        programId,
        semesterNo,
        status: 'PUBLISHED',
        ...(termId && { termId }),
      },
      'termId courseId',
    )
    .lean();
  if (!detail || !(await db.terms.exists({ _id: detail.termId, status: 'ACTIVE' }))) return [];
  const attempted = await db.enrollments.exists({
    studentId,
    termId: detail.termId,
    courseId: detail.courseId,
  });
  return attempted ? [] : [detail._id];
}

export async function calendar(query: CalendarSearch, scope: Scope) {
  const { termId, offeringId, from, to } = query;
  const { teacherId, departmentId, student, statuses } = scope;
  const sections = await db.offerings
    .find(
      {
        ...(termId && { termId }),
        ...(teacherId && { teacherId }),
        ...(departmentId && { departmentId }),
        ...(offeringId && { _id: offeringId }),
        ...(student && { _id: { $in: await studentOfferings(student, query) } }),
      },
      'teacherId termId courseId section',
    )
    .lean();
  const rows = await db.slots
    .find({
      ...(termId && { termId }),
      offeringId: { $in: sections.map((o) => o._id) },
      status: { $in: statuses },
      ...(from && { effectiveTo: { $gte: from } }),
      ...(to && { effectiveFrom: { $lte: to } }),
    })
    .lean();
  return { rows, sections: new Map(sections.map((o) => [String(o._id), o])) };
}

export async function labels(
  courseIds: DocumentId[],
  roomIds: string[],
  teacherIds: DocumentId[] = [],
) {
  const [courses, rooms, teachers] = await Promise.all([
    db.courses.find({ _id: { $in: courseIds } }, 'code title').lean(),
    db.rooms.find({ _id: { $in: roomIds } }, 'code').lean(),
    db.users.find({ _id: { $in: teacherIds } }, 'fullName').lean(),
  ]);
  return {
    courses: new Map(courses.map((c) => [String(c._id), c])),
    rooms: new Map(rooms.map((r) => [String(r._id), r.code])),
    teachers: new Map(teachers.map((t) => [String(t._id), t.fullName])),
  };
}

export async function slotTerm(id: string) {
  const row = await db.slots.findById(id, 'termId').lean();
  if (!row) throw new AppError('NOT_FOUND');
  return String(row.termId);
}
export async function getSlot(id: string, termId: string, session: ClientSession) {
  const row = await db.slots.findOne({ _id: id, termId }).session(session);
  if (!row) throw new AppError('NOT_FOUND');
  return row;
}
export function newSlot(
  input: SlotCreate,
  termId: DocumentId,
  authorId: DocumentId,
  replacesId?: DocumentId,
) {
  return new db.slots({
    ...input,
    termId,
    authorId,
    replacesId,
    status: replacesId ? 'PUBLISHED' : 'DRAFT',
  });
}
export const granted = (staffId: DocumentId, departmentId: string, session: ClientSession) =>
  db.staffGrants.exists({ staffId, departmentId, grants: 'calendar.draft' }).session(session);
export const roomFits = (roomId: string, capacity: number, session: ClientSession) =>
  db.rooms.exists({ _id: roomId, status: 'ACTIVE', capacity: { $gte: capacity } }).session(session);
export const roster = (offering: Offering, session: ClientSession) =>
  db.enrollments
    .distinct('studentId', {
      termId: offering.termId,
      offeringId: offering._id,
      status: 'ENROLLED',
    })
    .session(session);

export async function inventory(
  offering: Offering,
  slot: SlotCreate,
  session: ClientSession,
  exclude?: DocumentId,
) {
  const { termId, teacherId } = offering;
  const period = {
    effectiveFrom: { $lte: slot.effectiveTo },
    effectiveTo: { $gte: slot.effectiveFrom },
  };
  const published = await db.slots
    .find(
      {
        termId,
        status: 'PUBLISHED',
        ...(exclude && { _id: { $ne: exclude } }),
        ...(slot.kind === 'CLASS'
          ? period
          : { $or: [period, { kind: slot.kind, offeringId: offering._id }] }),
      },
      'offeringId roomId kind weekday date effectiveFrom effectiveTo startMin endMin',
    )
    .sort({ startMin: 1, _id: 1 })
    .session(session)
    .lean();
  const students = await roster(offering, session);
  const ids = published.map((s) => s.offeringId);
  const taught = await db.offerings
    .distinct('_id', { termId, teacherId, _id: { $in: ids } })
    .session(session);
  const attended = students.length
    ? await db.enrollments
        .distinct('offeringId', {
          termId,
          offeringId: { $in: ids },
          status: 'ENROLLED',
          studentId: { $in: students },
        })
        .session(session)
    : [];
  return {
    published,
    students,
    taught: new Set(taught.map(String)),
    attended: new Set(attended.map(String)),
  };
}

export async function savedAttendance(slotId: DocumentId, from: string, session: ClientSession) {
  const ids = await db.meetings.distinct('_id', { slotId, date: { $gte: from } }).session(session);
  return ids.length > 0 && db.attendance.exists({ meetingId: { $in: ids } }).session(session);
}
export function otherClasses(offering: Offering, except: DocumentId, session: ClientSession) {
  return db.slots
    .find({
      termId: offering.termId,
      offeringId: offering._id,
      _id: { $ne: except },
      kind: 'CLASS',
      status: 'PUBLISHED',
    })
    .session(session)
    .lean();
}

export function audit(
  session: ClientSession,
  actorId: DocumentId,
  requestId: string,
  action: string,
  data: SlotDto,
) {
  return new db.audit({
    actorId,
    requestId,
    action: `slots.${action}`,
    entity: 'slots',
    entityId: data.id,
    sanitizedDiff: data,
  }).save({ session });
}
export function enqueue(
  session: ClientSession,
  data: SlotDto,
  teacherId: DocumentId,
  students: DocumentId[],
) {
  const kind = 'SCHEDULE_RELEASE';
  const eventKey = `${kind}:${data.id}:${String(data.version)}`;
  const recipientIds = [teacherId, ...students.filter((id) => !id.equals(teacherId))];
  return db.outbox.updateOne(
    { eventKey },
    {
      $setOnInsert: {
        eventKey,
        kind,
        resourceId: data.id,
        recipientIds,
        state: 'PENDING',
        attempts: 0,
        nextRunAt: new Date(),
      },
    },
    { upsert: true, session, runValidators: true },
  );
}
