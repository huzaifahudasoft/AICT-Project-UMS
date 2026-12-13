import { AppError, DependencyConflict } from '@/lib/http/errors';
import type { Principal } from '@/modules/auth/service';
import type { OfferingSearch, TermDto, WindowSearch } from './dto';

export function visibleTerms(actor: Principal) {
  return actor.user.role === 'ADMIN' ? {} : { status: { $in: ['ACTIVE', 'CLOSED'] as const } };
}

export function offeringScope(
  { user, departmentId, capabilities }: Principal,
  input: OfferingSearch,
) {
  const { termId, programId, teacherId, semesterNo, status } = input;
  const filter = {
    ...(termId && { termId }),
    ...(programId && { programId }),
    ...(teacherId && { teacherId }),
    ...(semesterNo && { semesterNo }),
    ...(status && { status }),
  };
  switch (user.role) {
    case 'ADMIN':
      return filter;
    case 'TEACHER':
      if (teacherId && !user._id.equals(teacherId)) return null;
      return { ...filter, teacherId: String(user._id) };
    case 'STUDENT':
      if (
        !user.programId ||
        (programId && !user.programId.equals(programId)) ||
        (status && status !== 'PUBLISHED')
      )
        return null;
      return { ...filter, programId: String(user.programId), status: 'PUBLISHED' as const };
    case 'STAFF':
      if (
        !departmentId ||
        (!capabilities.includes('calendar.draft') && !capabilities.includes('registry.read'))
      )
        return null;
      return { ...filter, departmentId };
  }
}

export function windowScope({ user }: Principal, { termId, programId }: WindowSearch) {
  if (user.role === 'STUDENT' && user.programId) {
    if (programId && !user.programId.equals(programId)) throw new AppError('FORBIDDEN');
    programId = String(user.programId);
  } else if (user.role !== 'ADMIN') throw new AppError('FORBIDDEN');
  return { ...(termId && { termId }), ...(programId && { programId }) };
}

export function windowStatus(
  status: TermDto['status'] | undefined,
  window: { opensAt: Date; closesAt: Date },
  now: Date,
) {
  if (status !== 'ACTIVE' || now >= window.closesAt) return 'CLOSED';
  return now < window.opensAt ? 'UPCOMING' : 'OPEN';
}

export function requireUnlocked(status: TermDto['status']) {
  if (status === 'CLOSED') throw new AppError('TERM_LOCKED');
}
export function invalid(field: string, message: string): never {
  throw new AppError('VALIDATION_FAILED', message, { [field]: message });
}
export function requireComplete(missing: { section: string; count: number }[], pending: string[]) {
  if (!missing.length && !pending.length) return;
  const missingResults = missing.reduce((n, row) => n + row.count, 0);
  const reasons = ['Cannot close this term.'];
  if (missingResults)
    reasons.push(
      `Missing published results: ${missing.map((r) => `${r.section} (${String(r.count)})`).join(', ')}.`,
    );
  if (pending.length) reasons.push(`Pending withdrawal cases: ${pending.join(', ')}.`);
  throw new DependencyConflict(reasons.join(' '), {
    missingResults,
    pendingWithdrawals: pending.length,
  });
}
