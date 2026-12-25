import 'server-only';
import { createHash } from 'node:crypto';
import { mongo } from 'mongoose';
import { z } from 'zod';
import { calculateAttendancePercentage } from '@/lib/decimal';
import { withTransaction } from '@/lib/db/transaction';
import { AppError } from '@/lib/http/errors';
import { utcToCampus } from '@/lib/time/server';
import { lockIdentity } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import { editableTerm, lockTerm, offeringTerm } from '@/modules/terms/repo';
import type { CreateMeetingRequest, SaveMeetingRequest } from './dto';
import {
  eligibleOnDate,
  requireAssignedTeacher,
  requireCompleteSheet,
  validateMeetingDate,
} from './policy';
import { attendanceRows, db, roster } from './repo';

type Command<T> = { actor: Principal; input: T; requestId: string };
function teacher(actor: Principal) {
  if (actor.user.role !== 'TEACHER') throw new AppError('FORBIDDEN');
}
function readSection(actor: Principal, teacherId: { toString(): string }) {
  if (actor.user.role === 'ADMIN') return;
  requireAssignedTeacher(actor, teacherId);
}
function counts(rows: { status: string }[], threshold: string) {
  const present = rows.filter((r) => r.status === 'PRESENT').length;
  const value = calculateAttendancePercentage(present, rows.length, threshold);
  return {
    present,
    absent: rows.length - present,
    totalMeetings: rows.length,
    percentage: value.percentage === null ? null : value.display,
    isShortAttendance: value.belowThreshold,
  };
}
async function section(id: string) {
  const row = await db.offerings.findById(id).lean();
  if (!row) throw new AppError('NOT_FOUND');
  return row;
}
export async function createMeeting({ actor, input, requestId }: Command<CreateMeetingRequest>) {
  teacher(actor);
  const termId = await offeringTerm(input.offeringId);
  try {
    return await withTransaction(async (session) => {
      await lockTerm(termId, session);
      const account = await lockIdentity(actor, session);
      if (!account) throw new AppError('UNAUTHENTICATED');
      const offering = await db.offerings.findById(input.offeringId).session(session).lean();
      if (!offering) throw new AppError('NOT_FOUND');
      requireAssignedTeacher({ ...actor, user: account }, offering.teacherId);
      await editableTerm(termId, session);
      const slot = await db.slots
        .findOne({
          _id: input.slotId,
          offeringId: offering._id,
          termId: offering.termId,
          status: 'PUBLISHED',
          kind: 'CLASS',
        })
        .session(session)
        .lean();
      if (!slot)
        throw new AppError('VALIDATION_FAILED', 'Choose a published class slot for this section.');
      validateMeetingDate(input.date, slot, new Date());
      const meeting = await new db.meetings({
        offeringId: offering._id,
        slotId: slot._id,
        date: input.date,
        teacherId: actor.user._id,
      }).save({ session });
      await new db.audit({
        actorId: actor.user._id,
        requestId,
        entity: 'meetings',
        entityId: meeting._id,
        action: 'meetings.create',
        sanitizedDiff: { date: input.date, slotId: input.slotId },
      }).save({ session });
      return {
        id: String(meeting._id),
        offeringId: input.offeringId,
        slotId: input.slotId,
        date: input.date,
        version: meeting.version,
        roster: await roster(input.offeringId, input.date, session),
      };
    });
  } catch (error) {
    if (error instanceof mongo.MongoServerError && error.code === 11000)
      throw new AppError('DUPLICATE');
    throw error;
  }
}
const savedResponse = z.strictObject({
  data: z.strictObject({ id: z.string(), version: z.int(), submittedAt: z.iso.datetime() }),
  meta: z.strictObject({ requestId: z.string() }),
});
export async function saveMeetingEntries(
  { actor, input, requestId }: Command<SaveMeetingRequest>,
  id: string,
  key: string | null,
) {
  teacher(actor);
  if (!key) throw new AppError('PRECONDITION_REQUIRED', 'Supply an Idempotency-Key.');
  const scope = {
    actorId: actor.user._id,
    route: `/api/v1/attendance/meetings/${id}/entries`,
    key: z.uuid().toLowerCase().parse(key),
  };
  const bodyHash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  async function replay(session: import('mongoose').ClientSession | null = null) {
    const saved = await db.idempotency.findOne(scope).session(session).lean();
    if (!saved) return;
    if (saved.bodyHash !== bodyHash) throw new AppError('IDEMPOTENCY_KEY_REUSED');
    return savedResponse.parse(saved.safeResponse);
  }
  const preview = await db.meetings.findById(id).lean();
  if (!preview) throw new AppError('NOT_FOUND');
  requireAssignedTeacher(actor, (await section(String(preview.offeringId))).teacherId);
  const original = await replay();
  if (original) return original;
  const termId = await offeringTerm(String(preview.offeringId));
  try {
    return await withTransaction(async (session) => {
      await lockTerm(termId, session);
      const account = await lockIdentity(actor, session);
      if (!account) throw new AppError('UNAUTHENTICATED');
      const meeting = await db.meetings.findById(id).session(session);
      if (!meeting) throw new AppError('NOT_FOUND');
      const offering = await db.offerings.findById(meeting.offeringId).session(session).lean();
      if (!offering) throw new AppError('NOT_FOUND');
      requireAssignedTeacher({ ...actor, user: account }, offering.teacherId);
      const existing = await replay(session);
      if (existing) return existing;
      const term = await editableTerm(termId, session);
      if (meeting.version !== input.version) throw new AppError('STALE_VERSION');
      const students = await roster(String(offering._id), meeting.date, session);
      requireCompleteSheet(
        students.map((s) => s.enrollmentId),
        input.entries,
      );
      const before = await attendanceRows(
        students.map((s) => s.enrollmentId),
        session,
      );
      const priorSheet = before.filter((r) => String(r.meetingId) === id);
      if (priorSheet.length && !input.reason)
        throw new AppError('VALIDATION_FAILED', 'Enter a reason for the correction.');
      const policy = await db.policies.findById(term.policyId).session(session).lean();
      const threshold = policy?.threshold.toString() ?? '75';
      const savedMeetings = await db.meetings
        .find({
          _id: { $in: before.map((r) => r.meetingId) },
          offeringId: offering._id,
          submittedAt: { $exists: true },
        })
        .session(session)
        .lean();
      const enrolled = await db.enrollments
        .find({ _id: { $in: students.map((student) => student.enrollmentId) } })
        .session(session)
        .lean();
      const dates = new Map(savedMeetings.map((m) => [String(m._id), m.date]));
      const enrolledDates = new Map(
        enrolled.map((e) => [String(e._id), utcToCampus(e.enrolledAt).date]),
      );
      const validBefore = before.filter((r) => {
        const date = dates.get(String(r.meetingId));
        const start = enrolledDates.get(String(r.enrollmentId));
        return date !== undefined && start !== undefined && date >= start;
      });
      const byStudent = Map.groupBy(validBefore, (r) => String(r.enrollmentId));
      for (const entry of input.entries) {
        await db.attendance.updateOne(
          { meetingId: meeting._id, enrollmentId: entry.enrollmentId },
          {
            $set: { status: entry.status },
            $setOnInsert: { meetingId: meeting._id, enrollmentId: entry.enrollmentId },
          },
          { session, upsert: true, runValidators: true },
        );
      }
      const now = new Date();
      meeting.version += 1;
      await db.meetings.updateOne(
        { _id: meeting._id },
        { $set: { version: meeting.version, submittedAt: now, reason: input.reason ?? '' } },
        { session, runValidators: true },
      );
      for (const entry of input.entries) {
        const previous = byStudent.get(entry.enrollmentId) ?? [];
        const old = counts(previous, threshold);
        const next = counts(
          [...previous.filter((r) => String(r.meetingId) !== id), { status: entry.status }],
          threshold,
        );
        if (old.totalMeetings > 0 && !old.isShortAttendance && next.isShortAttendance) {
          const student = students.find((s) => s.enrollmentId === entry.enrollmentId);
          if (!student) throw new AppError('INTERNAL_ERROR');
          const eventKey = `short-attendance:${entry.enrollmentId}:${String(next.totalMeetings)}`;
          await db.outbox.updateOne(
            { eventKey },
            {
              $setOnInsert: {
                eventKey,
                kind: 'ATTENDANCE_RISK',
                resourceId: entry.enrollmentId,
                recipientIds: [student.studentId],
              },
              $set: { state: 'PENDING', attempts: 0, nextRunAt: now },
              $unset: { leaseUntil: 1, lastErrorCode: 1 },
            },
            { session, upsert: true, runValidators: true },
          );
        }
      }
      const data = { id, version: meeting.version, submittedAt: now.toISOString() };
      await new db.audit({
        actorId: actor.user._id,
        requestId,
        entity: 'meetings',
        entityId: meeting._id,
        action: 'meetings.attendance.save',
        reason: input.reason,
        sanitizedDiff: {
          before: priorSheet.map((r) => ({
            enrollmentId: String(r.enrollmentId),
            status: r.status,
          })),
          after: input.entries,
        },
      }).save({ session });
      const response = { data, meta: { requestId } };
      await new db.idempotency({
        ...scope,
        bodyHash,
        resultId: meeting._id,
        responseCode: 200,
        safeResponse: response,
        expiresAt: new Date(Date.now() + 86400000),
      }).save({ session });
      return response;
    });
  } catch (error) {
    if (
      error instanceof mongo.MongoError &&
      (error.hasErrorLabel('UnknownTransactionCommitResult') ||
        (error instanceof mongo.MongoServerError && error.code === 11000))
    ) {
      const saved = await replay();
      if (saved) return saved;
    }
    throw error;
  }
}
type Query = {
  page: number;
  pageSize: number;
  offeringId?: string | undefined;
  date?: string | undefined;
};
function paginate<T>(rows: T[], query: Query) {
  return {
    data: rows.slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
    total: rows.length,
  };
}
export async function getTeacherSections(actor: Principal, query: Query) {
  if (actor.user.role !== 'TEACHER' && actor.user.role !== 'ADMIN') throw new AppError('FORBIDDEN');
  const sections = await db.offerings
    .find({
      ...(actor.user.role === 'TEACHER' && { teacherId: actor.user._id }),
      ...(query.offeringId && { _id: query.offeringId }),
    })
    .sort({ section: 1, _id: 1 })
    .lean();
  const courses = await db.courses
    .find({ _id: { $in: sections.map((s) => s.courseId) } }, 'code title')
    .lean();
  const labels = new Map(courses.map((c) => [String(c._id), c]));
  return paginate(
    sections.map((s) => ({
      id: String(s._id),
      termId: String(s.termId),
      section: s.section,
      courseCode: labels.get(String(s.courseId))?.code ?? '',
      courseTitle: labels.get(String(s.courseId))?.title ?? '',
    })),
    query,
  );
}
export async function listMeetings(actor: Principal, query: Query) {
  if (actor.user.role !== 'TEACHER' && actor.user.role !== 'ADMIN') throw new AppError('FORBIDDEN');
  if (query.offeringId) readSection(actor, (await section(query.offeringId)).teacherId);
  const sections = await db.offerings
    .find(
      {
        ...(actor.user.role === 'TEACHER' && { teacherId: actor.user._id }),
        ...(query.offeringId && { _id: query.offeringId }),
      },
      '_id',
    )
    .lean();
  const meetings = await db.meetings
    .find({
      offeringId: { $in: sections.map((s) => s._id) },
      ...(query.date && { date: query.date }),
    })
    .sort({ date: -1, _id: 1 })
    .lean();
  const items = await Promise.all(
    meetings.map(async (m) => ({
      id: String(m._id),
      offeringId: String(m.offeringId),
      slotId: String(m.slotId),
      date: m.date,
      version: m.version,
      submittedAt: m.submittedAt?.toISOString() ?? null,
      reason: m.reason ?? null,
      roster: await roster(String(m.offeringId), m.date),
      entries: (await db.attendance.find({ meetingId: m._id }).lean()).map((r) => ({
        enrollmentId: String(r.enrollmentId),
        status: r.status,
      })),
    })),
  );
  return paginate(items, query);
}
export async function getMyAttendance(actor: Principal, query: Query) {
  if (actor.user.role !== 'STUDENT') throw new AppError('FORBIDDEN');
  const enrollments = await db.enrollments
    .find({ studentId: actor.user._id, ...(query.offeringId && { offeringId: query.offeringId }) })
    .lean();
  const items = await Promise.all(
    enrollments.map(async (e) => {
      const offering = await section(String(e.offeringId));
      const [course, term, rows] = await Promise.all([
        db.courses.findById(offering.courseId).lean(),
        db.terms.findById(offering.termId).lean(),
        attendanceRows([String(e._id)]),
      ]);
      const policy = term && (await db.policies.findById(term.policyId).lean());
      const meetings = await db.meetings
        .find({
          _id: { $in: rows.map((r) => r.meetingId) },
          offeringId: offering._id,
          submittedAt: { $exists: true },
        })
        .sort({ date: 1, _id: 1 })
        .lean();
      const valid = meetings.filter(
        (m) =>
          eligibleOnDate([e], m.date).length > 0 ||
          (e.status === 'WITHDRAWN' &&
            e.withdrawnAt &&
            m.date <= awaitCampusDate(e.withdrawnAt) &&
            awaitCampusDate(e.enrolledAt) <= m.date),
      );
      const slots = await db.slots
        .find({ _id: { $in: valid.map((m) => m.slotId) } }, 'startMin endMin')
        .lean();
      const slotsById = new Map(slots.map((slot) => [String(slot._id), slot]));
      const rowMap = new Map(rows.map((r) => [String(r.meetingId), r]));
      const history = valid.flatMap((m) => {
        const row = rowMap.get(String(m._id));
        return row
          ? [
              {
                meetingId: String(m._id),
                date: m.date,
                slotId: String(m.slotId),
                status: row.status,
                startMin: slotsById.get(String(m.slotId))?.startMin ?? null,
                endMin: slotsById.get(String(m.slotId))?.endMin ?? null,
                corrected: m.version > 2 || Boolean(m.reason),
              },
            ]
          : [];
      });
      return {
        enrollmentId: String(e._id),
        offeringId: String(offering._id),
        termId: String(offering.termId),
        courseCode: course?.code ?? '',
        courseTitle: course?.title ?? '',
        section: offering.section,
        ...counts(history, policy?.threshold.toString() ?? '75'),
        history,
      };
    }),
  );
  return paginate(items, query);
}
function awaitCampusDate(date: Date) {
  return utcToCampus(date).date;
}
export async function getSectionReport(actor: Principal, id: string, query: Query) {
  if (actor.user.role !== 'TEACHER' && actor.user.role !== 'ADMIN') throw new AppError('FORBIDDEN');
  const offering = await section(id);
  readSection(actor, offering.teacherId);
  const term = await db.terms.findById(offering.termId).lean();
  const policy = term && (await db.policies.findById(term.policyId).lean());
  const enrollments = await db.enrollments.find({ offeringId: id, status: 'ENROLLED' }).lean();
  const users = await db.users
    .find({ _id: { $in: enrollments.map((e) => e.studentId) } }, 'fullName rollOrEmpId')
    .lean();
  const usersById = new Map(users.map((u) => [String(u._id), u]));
  const meetings = await db.meetings
    .find({
      offeringId: id,
      submittedAt: { $exists: true },
      ...(query.date && { date: query.date }),
    })
    .lean();
  const dates = new Map(meetings.map((m) => [String(m._id), m.date]));
  const rows = await db.attendance.find({ meetingId: { $in: meetings.map((m) => m._id) } }).lean();
  const byEnrollment = Map.groupBy(rows, (r) => String(r.enrollmentId));
  return paginate(
    enrollments.map((e) => {
      const user = usersById.get(String(e.studentId));
      const relevant = (byEnrollment.get(String(e._id)) ?? []).filter((r) => {
        const date = dates.get(String(r.meetingId));
        return date && eligibleOnDate([e], date).length > 0;
      });
      return {
        enrollmentId: String(e._id),
        studentId: String(e.studentId),
        fullName: user?.fullName ?? '',
        rollOrEmpId: user?.rollOrEmpId ?? '',
        threshold: policy?.threshold.toString() ?? '75',
        ...counts(relevant, policy?.threshold.toString() ?? '75'),
      };
    }),
    query,
  );
}
