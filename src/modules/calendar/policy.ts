import { AppError } from '@/lib/http/errors';
import { expandWeeklySlots, intervalsOverlap, type utcToCampus } from '@/lib/time';
import type { Principal } from '@/modules/auth/service';
import { invalid } from '@/modules/terms/policy';
import type { CalendarSearch, SlotCreate, SlotDto } from './dto';
import type { inventory } from './repo';

export function requirePublisher(actor: Principal) {
  if (actor.user.role !== 'ADMIN' || !actor.capabilities.includes('calendar.publish'))
    throw new AppError('FORBIDDEN');
}

export function authorDepartment(actor: Principal) {
  if (actor.user.role === 'ADMIN') {
    requirePublisher(actor);
    return;
  }
  if (
    actor.user.role !== 'STAFF' ||
    !actor.staff?.grants.includes('calendar.draft') ||
    !actor.capabilities.includes('calendar.draft') ||
    actor.staff.departmentId !== actor.departmentId
  )
    throw new AppError('FORBIDDEN');
  return actor.staff.departmentId;
}

export function calendarScope(actor: Principal, { status }: CalendarSearch) {
  const { user } = actor;
  const statuses: SlotDto['status'][] = ['PUBLISHED'];
  if (user.role === 'STAFF' || user.role === 'ADMIN') statuses.push('DRAFT');
  if (user.role === 'ADMIN') statuses.push('SUPERSEDED', 'CANCELLED');
  return {
    statuses: status ? statuses.filter((s) => s === status) : statuses,
    departmentId: user.role === 'STAFF' ? authorDepartment(actor) : undefined,
    teacherId: user.role === 'TEACHER' ? user._id : undefined,
    student: user.role === 'STUDENT' ? user : undefined,
  };
}

type Timing = {
  kind: SlotCreate['kind'];
  weekday?: number | null;
  date?: string | null;
  effectiveFrom: string;
  effectiveTo: string;
  startMin: number;
  endMin: number;
};

export function occurrences(slot: Timing, from?: string, to?: string) {
  const effectiveFrom = from && from > slot.effectiveFrom ? from : slot.effectiveFrom;
  const effectiveTo = to && to < slot.effectiveTo ? to : slot.effectiveTo;
  if (effectiveFrom > effectiveTo) return [];
  if (slot.kind === 'CLASS' && slot.weekday)
    return expandWeeklySlots({ weekday: slot.weekday, effectiveFrom, effectiveTo });
  return slot.date && slot.date >= effectiveFrom && slot.date <= effectiveTo ? [slot.date] : [];
}

export function termDates(slot: SlotCreate, term: { startDate: string; endDate: string }) {
  if (slot.effectiveFrom < term.startDate || slot.effectiveTo > term.endDate)
    invalid(slot.kind === 'CLASS' ? 'effectiveFrom' : 'date', 'Choose dates within the term.');
  const dates = occurrences(slot);
  if (!dates.length) invalid('weekday', 'This weekday does not occur in the effective range.');
  return dates;
}

export function hasFutureClass(slot: Timing, now: ReturnType<typeof utcToCampus>) {
  return (
    slot.kind === 'CLASS' &&
    occurrences(slot, now.date).some((date) => date > now.date || slot.startMin > now.minutes)
  );
}

type Collision = 'ROOM_CONFLICT' | 'SECTION_CONFLICT' | 'TEACHER_CONFLICT' | 'STUDENT_CONFLICT';
const clock = (minutes: number) =>
  [Math.floor(minutes / 60), minutes % 60].map((v) => String(v).padStart(2, '0')).join(':');

export function conflict(
  slot: SlotCreate,
  conflictType: Collision | 'ROOM_CAPACITY' | 'DUPLICATE_EXAM',
  date: string,
): never {
  throw new AppError('SCHEDULE_CONFLICT', undefined, {
    conflictType,
    date,
    timeRange: `${clock(slot.startMin)}–${clock(slot.endMin)}`,
  });
}

export function checkCollisions(
  slot: SlotCreate,
  dates: string[],
  { published, taught, attended }: Awaited<ReturnType<typeof inventory>>,
) {
  const proposed = new Set(dates);
  let first: { type: Collision; date: string } | undefined;
  for (const other of published) {
    const id = String(other.offeringId);
    if (slot.kind !== 'CLASS' && id === slot.offeringId && other.kind === slot.kind)
      conflict(slot, 'DUPLICATE_EXAM', slot.date);
    if (!intervalsOverlap(slot.startMin, slot.endMin, other.startMin, other.endMin)) continue;
    let type: Collision;
    if (other.roomId.equals(slot.roomId)) type = 'ROOM_CONFLICT';
    else if (id === slot.offeringId) type = 'SECTION_CONFLICT';
    else if (taught.has(id)) type = 'TEACHER_CONFLICT';
    else if (attended.has(id)) type = 'STUDENT_CONFLICT';
    else continue;
    const date = occurrences(other, slot.effectiveFrom, slot.effectiveTo).find((d) =>
      proposed.has(d),
    );
    if (date && (!first || date < first.date)) first = { type, date };
  }
  if (first) conflict(slot, first.type, first.date);
}
