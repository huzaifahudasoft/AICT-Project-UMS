import 'server-only';
import { z } from 'zod';
import type { StaffGrant } from '@/lib/auth';
import type { DocumentId } from '@/lib/db';
import {
  assertSafeMinorUnits,
  calculateAttendancePercentage,
  calculateGpa,
  roundHalfUp,
} from '@/lib/decimal';
import { AppError } from '@/lib/http/errors';
import { campusToUtc, expandWeeklySlots, parseCampusDate, utcToCampus } from '@/lib/time';
import type { Principal } from '@/modules/auth/service';
import { windowStatus } from '@/modules/terms/policy';
import { accountOverview, activeUsersByRole } from '@/modules/users/service';
import type { Attendance, DashboardDto, Queue, SessionItem, TermOption } from './dto';
import { deskGrants, requireDashboard } from './policy';
import * as repo from './repo';
import type { LedgerRow, RosterInterval } from './schema';

type Term = Awaited<ReturnType<typeof repo.terms>>[number];
type Section = Awaited<ReturnType<typeof repo.sections>>[number];
type Timetable = Awaited<ReturnType<typeof repo.timetable>>;
type Dated = { _id: DocumentId; createdAt: Date };
const oldest = (a: { createdAt: string }, b: { createdAt: string }) =>
  a.createdAt.localeCompare(b.createdAt);
const chronological = (
  a: { date: string; startMin: number },
  b: { date: string; startMin: number },
) => a.date.localeCompare(b.date) || a.startMin - b.startMin;
const option = ({ _id, code, status, timezone }: Term): TermOption => ({
  id: String(_id),
  code,
  status,
  timezone,
});
const label = ({ _id, code, title, section }: Section) => ({
  id: String(_id),
  code,
  title,
  section,
});
const work = ({ _id, createdAt }: Dated, title: string, reference: string) => ({
  id: String(_id),
  createdAt: createdAt.toISOString(),
  title,
  reference,
});

export async function portalInfo(actor: Principal) {
  requireDashboard(actor);
  const [terms, { branding, unreadCount, messages }, overview] = await Promise.all([
    repo.terms(actor),
    repo.header(actor.user._id),
    accountOverview(actor),
  ]);
  const names = z.record(z.string(), z.string()).safeParse(branding).data;
  const institution =
    typeof branding === 'string'
      ? branding
      : (names?.institution ?? names?.institutionName ?? names?.name ?? 'Campus Atlas');
  return {
    ...overview,
    institution,
    terms: terms.map((t) => ({ ...option(t), startDate: t.startDate, endDate: t.endDate })),
    unreadCount,
    messages: messages.map(({ _id, title, createdAt }) => ({
      id: String(_id),
      title,
      createdAt: createdAt.toISOString(),
    })),
  };
}

function feeSummary(ledger: LedgerRow[]) {
  const invoicedMinor = ledger.reduce((total, row) => total + row.totalMinor, 0);
  const collectedMinor = ledger.reduce((total, row) => total + row.collectedMinor, 0);
  const outstandingMinor = invoicedMinor - collectedMinor;
  for (const sum of [invoicedMinor, collectedMinor, outstandingMinor]) assertSafeMinorUnits(sum);
  return { invoicedMinor, collectedMinor, outstandingMinor };
}

async function administration(actor: Principal, term?: Term) {
  const [active, sections, counts, ledger, { cases, slots, invoices, notices }] = await Promise.all(
    [
      activeUsersByRole(actor),
      term ? repo.sections(term._id, 'university') : [],
      term ? repo.registrationCounts(term._id) : [],
      term ? repo.ledger(term._id, 'university') : [],
      repo.pendingApprovals(term?._id),
    ],
  );
  const enrolled = new Map(counts.map((row) => [String(row._id), row.count]));
  const approvals = [
    ...cases.map((row) => ({ ...work(row, row.subject, row.caseNo), kind: 'CASE' as const })),
    ...slots.map((row) => ({
      ...work(row, `${row.kind} schedule`, row.effectiveFrom),
      kind: 'SCHEDULE' as const,
    })),
    ...invoices.map((row) => ({
      ...work(row, 'Fee proposal', 'Draft invoice'),
      kind: 'INVOICE' as const,
    })),
    ...notices.map((row) => ({
      ...work(row, row.title, 'Department notice'),
      kind: 'NOTICE' as const,
    })),
  ].sort(oldest);
  return {
    role: 'ADMIN' as const,
    activeUsersByRole: active,
    liveOfferings: sections.filter((row) => row.status === 'PUBLISHED').length,
    enrollment: sections.map((row) => ({
      ...label(row),
      enrolled: enrolled.get(String(row._id)) ?? 0,
      capacity: row.capacity,
    })),
    fees: feeSummary(ledger),
    pendingApprovals: approvals.length,
    approvals,
  };
}

function eligible(row: RosterInterval, start: Date) {
  return row.enrolledAt <= start && (!row.withdrawnAt || start < row.withdrawnAt);
}

function schedule(term: Term, sections: Section[], { slots, rooms }: Timetable) {
  const byId = new Map(sections.map((row) => [String(row._id), row]));
  return slots
    .flatMap((slot) => {
      const section = byId.get(String(slot.offeringId));
      const from = slot.effectiveFrom > term.startDate ? slot.effectiveFrom : term.startDate;
      const to = slot.effectiveTo < term.endDate ? slot.effectiveTo : term.endDate;
      if (!section || section.status !== 'PUBLISHED' || slot.status !== 'PUBLISHED' || from > to)
        return [];
      const { kind, startMin, endMin, weekday } = slot;
      const dates = weekday
        ? expandWeeklySlots({ weekday, effectiveFrom: from, effectiveTo: to })
        : slot.date && slot.date >= from && slot.date <= to
          ? [slot.date]
          : [];
      const room = rooms.get(String(slot.roomId)) ?? 'Room unavailable';
      return dates.map((date) => {
        const item: SessionItem = { ...label(section), kind, startMin, endMin, date, room };
        return {
          slotId: String(slot._id),
          item,
          start: campusToUtc(date, startMin, term.timezone),
        };
      });
    })
    .sort((a, b) => chronological(a.item, b.item));
}

async function teaching(teacherId: DocumentId, term: Term | undefined, now: Date, today: string) {
  const sections = term ? await repo.sections(term._id, { teacherId }) : [];
  const ids = sections.map((s) => s._id);
  const [calendar, { roster, meetings, published }] = await Promise.all([
    term ? repo.timetable(term._id, ids, false) : null,
    term ? repo.teaching(term._id, ids, now) : { roster: [], meetings: [], published: [] },
  ]);
  const classes =
    term && calendar
      ? schedule(term, sections, calendar).filter((c) => c.item.kind === 'CLASS')
      : [];
  const saved = new Set(meetings.map((m) => `${String(m.slotId)}:${m.date}`));
  const enrolled = Map.groupBy(roster, (row) => String(row.offeringId));
  const incompleteAttendance = classes
    .filter(
      ({ slotId, item, start }) =>
        term?.status === 'ACTIVE' &&
        start <= now &&
        !saved.has(`${slotId}:${item.date}`) &&
        enrolled.get(item.id)?.some((row) => eligible(row, start)),
    )
    .map((c) => c.item);
  const counts = new Map(published.map((row) => [String(row._id), row.count]));
  const cards = sections.map((row) => ({
    ...label(row),
    occupied: row.occupied,
    capacity: row.capacity,
    published: counts.get(String(row._id)) ?? 0,
  }));
  return {
    role: 'TEACHER' as const,
    todayClasses: classes.filter((c) => c.item.date === today).map((c) => c.item),
    incompleteAttendance,
    incompleteAttendanceCount: incompleteAttendance.length,
    publication: {
      published: cards.reduce((n, c) => n + c.published, 0),
      total: cards.reduce((n, c) => n + c.occupied, 0),
    },
    sections: cards,
  };
}

async function histories(
  term: Term,
  now: Date,
  sections: Section[],
  roster: RosterInterval[],
  calendar: Timetable,
  threshold: string,
) {
  const { entries, meetings } = await repo.attendance(
    roster.map((e) => e._id),
    sections.map((s) => s._id),
  );
  const slots = new Map(calendar.slots.map((s) => [String(s._id), s]));
  const byEnrollment = Map.groupBy(entries, (row) => String(row.enrollmentId));
  return sections.map((section): Attendance => {
    const enrollment = roster.find((row) => section._id.equals(row.offeringId));
    if (!enrollment) throw new Error('Missing enrollment');
    const evidence = (byEnrollment.get(String(enrollment._id)) ?? [])
      .flatMap((entry) => {
        const meeting = meetings.get(String(entry.meetingId));
        const slot = meeting && slots.get(String(meeting.slotId));
        if (
          !meeting ||
          !slot ||
          !meeting.offeringId.equals(section._id) ||
          !slot.offeringId.equals(section._id)
        )
          return [];
        const start = campusToUtc(meeting.date, slot.startMin, term.timezone);
        if (start > now || !eligible(enrollment, start)) return [];
        return [{ date: meeting.date, startMin: slot.startMin, status: entry.status }];
      })
      .sort(chronological);
    const present = evidence.filter((e) => e.status === 'PRESENT').length;
    const total = evidence.length;
    const { display, belowThreshold } = calculateAttendancePercentage(present, total, threshold);
    return { ...label(section), present, total, display, belowThreshold, evidence };
  });
}

async function studies({ user }: Principal, term: Term | undefined, now: Date, today: string) {
  const studentId = user._id;
  const [{ enrolled, results }, policy, window, ledger] = await Promise.all([
    repo.studentRecords(studentId, now),
    term ? repo.policy(term.policyId) : null,
    term && user.programId ? repo.enrollmentWindow(term._id, user.programId) : null,
    term ? repo.ledger(term._id, { studentId }) : [],
  ]);
  const roster = enrolled.filter((e) => term?._id.equals(e.termId) && eligible(e, now));
  const offeringIds = roster.map((e) => e.offeringId);
  const [sections, calendar, notices] = await Promise.all([
    term ? repo.sections(term._id, { offeringIds }) : [],
    term ? repo.timetable(term._id, offeringIds, true) : null,
    repo.notices(user.departmentId, offeringIds, now),
  ]);
  const events = term && calendar ? schedule(term, sections, calendar) : [];
  const end = parseCampusDate(today).add({ days: 7 }).toString();
  const threshold = policy?.threshold.toString() ?? null;
  const attempts = results.filter((r) => term?._id.equals(r.termId));
  function average(rows: typeof results) {
    const gpa = calculateGpa(
      rows.map((r) => ({ points: r.points.toString(), credits: r.credits })),
    );
    return gpa ? roundHalfUp(gpa) : '-';
  }
  const status = window ? windowStatus(term?.status, window, now) : 'UNSCHEDULED';
  return {
    role: 'STUDENT',
    nextClass: events.find((e) => e.item.kind === 'CLASS' && e.start >= now)?.item ?? null,
    enrollmentWindow: {
      status,
      opensAt: window?.opensAt.toISOString() ?? null,
      closesAt: window?.closesAt.toISOString() ?? null,
    },
    creditLoad: sections.reduce((n, s) => n + s.credits, 0),
    creditCap: policy?.creditCap ?? null,
    threshold,
    attendance:
      term && calendar && threshold
        ? await histories(term, now, sections, roster, calendar, threshold)
        : [],
    gpa: average(attempts),
    cgpa: average(results),
    provisional: attempts.length < roster.length,
    unpaidMinor: feeSummary(ledger).outstandingMinor,
    agenda: events.filter((e) => e.item.date >= today && e.item.date < end).map((e) => e.item),
    notices: notices.flatMap((n) =>
      n.publishedAt
        ? [
            {
              id: String(n._id),
              title: n.title,
              body: n.body,
              publishedAt: n.publishedAt.toISOString(),
            },
          ]
        : [],
    ),
  } as const;
}

async function queue(
  grant: StaffGrant,
  desk: { departmentId: DocumentId; staffId: DocumentId },
  term?: Term,
): Promise<Queue> {
  const items: Queue['items'] = [];
  switch (grant) {
    case 'registry.read': {
      const { count, students } = await repo.registry(desk);
      return {
        grant,
        count,
        items: students.map((row) => ({
          ...work(row, row.fullName, row.rollOrEmpId),
          next: 'VIEW',
        })),
      };
    }
    case 'calendar.draft':
      if (term)
        for (const row of await repo.calendarDrafts(desk, term._id))
          items.push({
            ...work(row, `${row.kind} schedule`, row.effectiveFrom),
            next: 'AWAITING_ADMIN',
          });
      break;
    case 'finance.draft':
      if (term)
        for (const row of await repo.feeDrafts(desk, term._id))
          items.push({ ...work(row, 'Fee proposal', 'Draft invoice'), next: 'AWAITING_ADMIN' });
      break;
    case 'finance.post':
      if (term)
        for (const row of await repo.ledger(term._id, { departmentId: desk.departmentId }))
          if (row.balanceMinor > 0)
            items.push({
              ...work(
                { _id: row._id, createdAt: row.issuedAt },
                'Outstanding voucher',
                row.voucherNo,
              ),
              next: 'POST',
            });
      break;
    case 'cases.triage':
      for (const row of await repo.serviceCases(desk))
        items.push({
          ...work(row, row.subject, row.caseNo),
          next: row.status === 'FORWARDED' ? 'AWAITING_ADMIN' : row.assigneeId ? 'REVIEW' : 'CLAIM',
        });
      break;
    case 'notices.draft':
      for (const row of await repo.noticeDrafts(desk))
        items.push({ ...work(row, row.title, 'Department notice'), next: 'AWAITING_ADMIN' });
  }
  return { grant, count: items.length, items: items.sort(oldest).slice(0, 10) };
}

async function desk(actor: Principal, term?: Term) {
  const { departmentId, _id: staffId } = actor.user;
  const grants = deskGrants(actor);
  const [overview, queues] = await Promise.all([
    accountOverview(actor),
    departmentId
      ? Promise.all(grants.map((grant) => queue(grant, { departmentId, staffId }, term)))
      : [],
  ]);
  return { role: 'STAFF' as const, department: overview.department ?? null, grants, queues };
}

export async function getDashboard(actor: Principal, termId?: string): Promise<DashboardDto> {
  requireDashboard(actor);
  const terms = await repo.terms(actor);
  const term = terms.find((row) => (termId ? row._id.equals(termId) : row.status === 'ACTIVE'));
  if (termId && !term) throw new AppError('NOT_FOUND');
  const now = new Date();
  const today = utcToCampus(now, term?.timezone).date;
  const common = {
    userId: String(actor.user._id),
    term: term ? option(term) : null,
    today,
    generatedAt: now.toISOString(),
  };
  switch (actor.user.role) {
    case 'ADMIN':
      return { ...common, ...(await administration(actor, term)) };
    case 'TEACHER':
      return { ...common, ...(await teaching(actor.user._id, term, now, today)) };
    case 'STUDENT':
      return { ...common, ...(await studies(actor, term, now, today)) };
    case 'STAFF':
      return { ...common, ...(await desk(actor, term)) };
  }
}
