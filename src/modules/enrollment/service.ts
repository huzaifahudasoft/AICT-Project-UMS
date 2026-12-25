import 'server-only';
import { Temporal } from '@js-temporal/polyfill';
import { mongo, type ClientSession } from 'mongoose';
import { withTransaction } from '@/lib/db/transaction';
import { AppError } from '@/lib/http/errors';
import { idempotentCreate } from '@/lib/http/idempotency';
import { resolveTimeZone } from '@/lib/config/timezone';
import { lockIdentity } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import { editableTerm, lockTerm, offeringTerm } from '@/modules/terms/repo';
import {
  confirmedEnrollment,
  type EligibleOfferings,
  type EnrollmentDto,
  type EnrollmentSearch,
  type EnrollRequest,
  type OwnEnrollment,
  type RosterEntry,
  type RosterSearch,
  type Schedule,
  type WithdrawalCase,
  type WithdrawalRequest,
} from './dto';
import {
  eligibility,
  enrollmentScope,
  requireEligible,
  requireStudent,
  rosterScope,
} from './policy';
import * as repo from './repo';

type Command<T> = { actor: Principal; input: T; requestId: string };
type Labels = Awaited<ReturnType<typeof repo.sectionLabels>>;
type Row = Awaited<ReturnType<typeof repo.list>>['rows'][number];

function sectionDto(section: repo.Section, labels: Labels) {
  const offeringId = String(section._id);
  const course = labels.courses.get(String(section.courseId));
  const teacherName = labels.teachers.get(String(section.teacherId));
  if (!course || !teacherName) throw new AppError('INTERNAL_ERROR');
  const schedule = (labels.schedule.get(offeringId) ?? []).map((s): Schedule => {
    const { kind, weekday, date, effectiveFrom, effectiveTo, startMin, endMin } = s;
    const roomCode = labels.rooms.get(String(s.roomId)) ?? 'Room unavailable';
    const time = { startMin, endMin, roomCode };
    if (kind === 'CLASS' && weekday) return { kind, weekday, effectiveFrom, effectiveTo, ...time };
    if (kind !== 'CLASS' && date) return { kind, date, ...time };
    throw new AppError('INTERNAL_ERROR');
  });
  return {
    offeringId,
    courseCode: course.code,
    courseTitle: course.title,
    section: section.section,
    credits: section.credits,
    teacherName,
    schedule,
  };
}

function campusInstant(date: Date, timezone: string) {
  return Temporal.Instant.fromEpochMilliseconds(date.getTime())
    .toZonedDateTimeISO(timezone)
    .toString({ timeZoneName: 'never', fractionalSecondDigits: 3 });
}

export async function getEligibleOfferings(actor: Principal): Promise<EligibleOfferings> {
  const student = requireStudent(actor);
  const term = await repo.activeTerm();
  if (!term)
    return {
      termId: null,
      termCode: null,
      currentCredits: 0,
      creditCap: 18,
      offerings: [],
      window: {
        status: 'CLOSED',
        opensAt: null,
        closesAt: null,
        timezone: resolveTimeZone(process.env),
      },
    };
  const state = await repo.registration(student, term);
  const { sections, slots, window } = state;
  const labels = await repo.sectionLabels(sections, slots);
  const { status, currentCredits, creditCap, blockingReasons } = eligibility(
    student,
    state,
    new Date(),
  );
  const { timezone } = term;
  const offerings = sections
    .filter((s) => s.status === 'PUBLISHED')
    .map((s) => ({
      ...sectionDto(s, labels),
      capacity: s.capacity,
      occupied: s.occupied,
      remainingSeats: s.capacity - s.occupied,
      blockingReasons: blockingReasons(s),
    }))
    .sort((a, b) => a.courseCode.localeCompare(b.courseCode) || a.section.localeCompare(b.section));
  return {
    termId: String(term._id),
    termCode: term.code,
    currentCredits,
    creditCap,
    offerings,
    window: {
      status,
      timezone,
      opensAt: window && campusInstant(window.opensAt, timezone),
      closesAt: window && campusInstant(window.closesAt, timezone),
    },
  };
}

async function activeTerm(id: string, session: ClientSession) {
  const term = await editableTerm(id, session);
  if (term.status !== 'ACTIVE') throw new AppError('TERM_LOCKED');
  return term;
}

export async function enrollStudent(
  { actor, input, requestId }: Command<EnrollRequest>,
  key: string | null,
) {
  const { _id } = requireStudent(actor);
  const attempt = idempotentCreate(_id, '/api/v1/enrollments', key, input, confirmedEnrollment);
  const previous = await attempt.replay();
  if (previous) return previous;
  const termId = await offeringTerm(input.offeringId);
  try {
    return await withTransaction(async (session) => {
      await lockTerm(termId, session);
      const student = requireStudent(actor, await lockIdentity(actor, session));
      const replay = await attempt.replay(session);
      if (replay) return replay;
      const term = await activeTerm(termId, session);
      const state = await repo.registration(student, term, session, input.offeringId);
      const section = state.sections.find((s) => s._id.equals(input.offeringId));
      if (section?.status !== 'PUBLISHED')
        throw new AppError('CONFLICT', 'This section is not open for enrollment.');
      const now = new Date();
      requireEligible(eligibility(student, state, now).blockingReasons(section));
      const data = await repo.reserve(section, student._id, now, session);
      await repo.audit(session, student._id, requestId, 'enrollments', data);
      await repo.enqueue(session, data.id, student._id, section.teacherId);
      return attempt.save(data, requestId, session);
    });
  } catch (error) {
    const duplicate = error instanceof mongo.MongoServerError && error.code === 11000;
    const uncertain =
      error instanceof mongo.MongoError && error.hasErrorLabel('UnknownTransactionCommitResult');
    if (!duplicate && !uncertain) throw error;
    const saved = await attempt.replay();
    if (saved) return saved;
    if (duplicate && error.message.includes('uq_enrollments_')) throw new AppError('DUPLICATE');
    throw new AppError('CONFLICT', 'Confirmation unavailable. Retry with the same key.');
  }
}

function registrationDto(row: Row) {
  return {
    id: String(row._id),
    termId: String(row.termId),
    courseId: String(row.courseId),
    offeringId: String(row.offeringId),
    status: row.status,
    enrolledAt: row.enrolledAt.toISOString(),
    ...(row.withdrawnAt && { withdrawnAt: row.withdrawnAt.toISOString() }),
  };
}

export async function listEnrollments(actor: Principal, query: EnrollmentSearch) {
  const { rows, total } = await repo.list(query, enrollmentScope(actor, query.studentId));
  const data: EnrollmentDto[] = rows.map((r) => ({
    ...registrationDto(r),
    studentId: String(r.studentId),
  }));
  return { data, total };
}

export async function getMyEnrollments(actor: Principal, query: EnrollmentSearch) {
  const { _id: studentId } = requireStudent(actor);
  const { rows, total } = await repo.list(query, { studentId });
  if (!rows.length) return { data: [], total };
  const { labels, terms, sections, cases, results } = await repo.history(studentId, rows);
  const data = rows.map((row): OwnEnrollment => {
    const record = registrationDto(row);
    const term = terms.get(record.termId);
    const section = sections.get(record.offeringId);
    if (!term || term.status === 'DRAFT' || !section?.termId.equals(row.termId))
      throw new AppError('INTERNAL_ERROR');
    const pendingCaseNo = cases.get(record.id);
    return {
      ...record,
      ...sectionDto(section, labels),
      termCode: term.code,
      semesterNo: section.semesterNo,
      termStatus: term.status,
      canRequestWithdrawal:
        term.status === 'ACTIVE' &&
        row.status === 'ENROLLED' &&
        !results.has(record.id) &&
        !pendingCaseNo,
      ...(pendingCaseNo && { pendingCaseNo }),
    };
  });
  return { data, total };
}

export async function getOfferingRoster(actor: Principal, id: string, query: RosterSearch) {
  const { rows, total } = await repo.roster(id, rosterScope(actor), query);
  const data: RosterEntry[] = rows.map((r) => ({
    enrollmentId: String(r.enrollmentId),
    studentId: String(r.studentId),
    fullName: r.fullName,
    rollOrEmpId: r.rollOrEmpId,
    enrolledAt: r.enrolledAt.toISOString(),
    status: r.status,
  }));
  return { data, total };
}

export async function requestWithdrawal(
  { actor, input, requestId }: Command<WithdrawalRequest>,
  id: string,
) {
  const { _id } = requireStudent(actor);
  if (!actor.capabilities.includes('cases.submit')) throw new AppError('FORBIDDEN');
  const termId = await repo.enrollmentTerm(id, _id);
  return withTransaction(async (session) => {
    await lockTerm(termId, session);
    const student = requireStudent(actor, await lockIdentity(actor, session));
    await activeTerm(termId, session);
    const target = await repo.withdrawalTarget(id, termId, student._id, session);
    const row = await repo.openCase(target, input, session);
    const data: WithdrawalCase = {
      id: String(row._id),
      enrollmentId: id,
      caseNo: row.caseNo,
      type: 'WITHDRAWAL',
      status: 'PENDING',
      createdAt: row.createdAt.toISOString(),
    };
    await repo.audit(session, student._id, requestId, 'cases', data);
    return data;
  });
}
