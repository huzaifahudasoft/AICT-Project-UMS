import type { DocumentId } from '@/lib/db';
import { AppError } from '@/lib/http/errors';
import { intervalsOverlap } from '@/lib/time';
import type { Account } from '@/modules/auth/repo';
import type { Principal } from '@/modules/auth/service';
import { occurrences } from '@/modules/calendar/policy';
import { registryDepartment } from '@/modules/staff/policy';
import { windowStatus } from '@/modules/terms/policy';
import type { BlockingReason } from './dto';
import type { registration, Section } from './repo';

export type Student = { _id: DocumentId; programId: DocumentId; semesterNo: number };
export type EnrollmentScope = {
  studentId?: DocumentId;
  teacherId?: DocumentId;
  departmentId?: string;
};

export function requireStudent(actor: Principal, account: Account = actor.user): Student {
  const { _id, role, status, mustChangePassword, programId, semesterNo } = account;
  if (
    role !== 'STUDENT' ||
    status !== 'ACTIVE' ||
    mustChangePassword ||
    !programId ||
    !semesterNo ||
    !actor.capabilities.includes('enrollment.self')
  )
    throw new AppError('FORBIDDEN');
  return { _id, programId, semesterNo };
}

export function rosterScope(actor: Principal): EnrollmentScope {
  const { user, capabilities } = actor;
  if (user.role === 'ADMIN' && capabilities.includes('catalog.manage')) return {};
  if (user.role === 'TEACHER' && capabilities.includes('sections.assigned'))
    return { teacherId: user._id };
  if (user.role === 'STAFF') {
    const departmentId = registryDepartment(actor);
    if (departmentId && departmentId === actor.departmentId) return { departmentId };
  }
  throw new AppError('FORBIDDEN');
}

export function enrollmentScope(actor: Principal, studentId?: string): EnrollmentScope {
  if (actor.user.role !== 'STUDENT') return rosterScope(actor);
  const { _id } = requireStudent(actor);
  if (studentId && !_id.equals(studentId)) throw new AppError('FORBIDDEN');
  return { studentId: _id };
}

type Slot = Parameters<typeof occurrences>[0];
export function scheduleConflicts(proposed: Slot[], current: Slot[]) {
  if (!current.length) return false;
  return proposed.some((slot) => {
    const dates = new Set(occurrences(slot));
    return current.some(
      (other) =>
        intervalsOverlap(slot.startMin, slot.endMin, other.startMin, other.endMin) &&
        occurrences(other, slot.effectiveFrom, slot.effectiveTo).some((date) => dates.has(date)),
    );
  });
}

export function eligibility(
  student: Student,
  { attempts, sections, slots, window, creditCap }: Awaited<ReturnType<typeof registration>>,
  now: Date,
) {
  const status = window ? windowStatus('ACTIVE', window, now) : 'CLOSED';
  const byCourse = new Map(attempts.map((a) => [String(a.courseId), a]));
  const enrolled = new Set(
    attempts.filter((a) => a.status === 'ENROLLED').map((a) => String(a.offeringId)),
  );
  const current = sections.filter((s) => enrolled.has(String(s._id)));
  if (current.length !== enrolled.size) throw new AppError('INTERNAL_ERROR');
  const currentCredits = current.reduce((total, s) => total + s.credits, 0);
  const currentSlots = slots.filter((s) => enrolled.has(String(s.offeringId)));
  const schedule = Map.groupBy(slots, (s) => String(s.offeringId));

  function blockingReasons(section: Section) {
    const reasons: BlockingReason[] = [];
    const id = String(section._id);
    const attempt = byCourse.get(String(section.courseId));
    if (!student.programId.equals(section.programId)) reasons.push('PROGRAM_MISMATCH');
    if (student.semesterNo !== section.semesterNo) reasons.push('SEMESTER_MISMATCH');
    if (status !== 'OPEN') reasons.push('WINDOW_CLOSED');
    if (section.occupied >= section.capacity) reasons.push('CAPACITY_REACHED');
    if (enrolled.has(id)) reasons.push('ALREADY_ENROLLED');
    else {
      if (currentCredits + section.credits > creditCap) reasons.push('CREDIT_CAP_EXCEEDED');
      if (attempt)
        reasons.push(
          attempt.status === 'WITHDRAWN' ? 'WITHDRAWN_TERM_ATTEMPT' : 'DUPLICATE_COURSE',
        );
      if (scheduleConflicts(schedule.get(id) ?? [], currentSlots))
        reasons.push('SCHEDULE_CONFLICT');
    }
    return reasons;
  }
  return { status, currentCredits, creditCap, blockingReasons } as const;
}

export function requireEligible(reasons: BlockingReason[]) {
  if (reasons.includes('WINDOW_CLOSED')) throw new AppError('WINDOW_CLOSED');
  if (reasons.includes('PROGRAM_MISMATCH') || reasons.includes('SEMESTER_MISMATCH'))
    throw new AppError('CONFLICT', 'This section does not match your program and semester.');
  if (
    reasons.includes('ALREADY_ENROLLED') ||
    reasons.includes('DUPLICATE_COURSE') ||
    reasons.includes('WITHDRAWN_TERM_ATTEMPT')
  )
    throw new AppError('DUPLICATE', 'You have already attempted this course this term.');
  if (reasons.includes('CREDIT_CAP_EXCEEDED'))
    throw new AppError('CONFLICT', 'This section would exceed your term credit limit.');
  if (reasons.includes('SCHEDULE_CONFLICT')) throw new AppError('SCHEDULE_CONFLICT');
  // Capacity is enforced by the conditional seat increment.
}
