import {
  ArrowRight,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  Clock3,
  GraduationCap,
  MapPin,
  Megaphone,
  School,
  TriangleAlert,
  Users,
  Wallet,
} from 'lucide-react';
import { useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState, StatusBadge } from '@/components/ui/feedback';
import { KpiCard } from '@/components/ui/kpi-card';
import { RecordPage } from '@/components/ui/record-page';
import type { Attendance, SessionItem } from '@/modules/reports/dto';
import { RosterButton } from './enrollment/roster';
import { pkr, type View } from './panels';

function clock(min: number) {
  return [Math.floor(min / 60), min % 60].map((n) => String(n).padStart(2, '0')).join(':');
}
function day(date: string, year = false) {
  return new Date(date).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(year && { year: 'numeric' }),
  });
}
function stamp(when: string, timezone?: string) {
  return new Date(when).toLocaleString('en-GB', {
    timeZone: timezone ?? 'Asia/Karachi',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function Agenda({
  title,
  id,
  sessions,
  caption,
  empty,
}: {
  title: string;
  id: string;
  sessions: SessionItem[];
  caption: string;
  empty: string;
}) {
  return (
    <section id={id} className="panel col-span-full wide:col-span-6">
      <div className="section-head">
        <h2 className="subheading">{title}</h2>
        <span className="text-xs text-muted">{caption}</span>
      </div>
      {sessions.length ? (
        <ul className="divide-y divide-line">
          {sessions.map((item) => (
            <li
              key={`${item.id}-${item.date}-${String(item.startMin)}`}
              className="flex items-center gap-4 px-5 py-4"
            >
              <div className="shrink-0 border-r-2 border-action/60 pr-4 text-sm font-semibold">
                <time dateTime={item.date}>{day(item.date)}</time>
                <p className="mt-1 text-xs font-medium text-muted">
                  {clock(item.startMin)}–{clock(item.endMin)}
                </p>
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold">
                  {item.title}
                  {item.kind !== 'CLASS' && ` · ${item.kind}`}
                </h3>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <span>
                    {item.code} · {item.section}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin size={13} />
                    {item.room}
                  </span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No classes scheduled" icon={CalendarDays}>
          {empty}
        </EmptyState>
      )}
    </section>
  );
}

export function TeacherDashboard({ data }: { data: View<'TEACHER'> }) {
  const { todayClasses, sections, incompleteAttendanceCount, incompleteAttendance, publication } =
    data;
  const [showAll, setShowAll] = useState(false);
  const timezone = data.term?.timezone ?? 'Asia/Karachi';
  return (
    <>
      <KpiCard
        title="Today’s classes"
        icon={CalendarDays}
        value={todayClasses.length}
        href="#today"
      >
        {timezone}
      </KpiCard>
      <KpiCard
        title="Incomplete attendance"
        icon={ClipboardList}
        color="amber"
        value={incompleteAttendanceCount}
        href="#attendance"
      >
        {incompleteAttendanceCount ? 'Sheets to complete' : 'No missing sheets'}
      </KpiCard>
      <KpiCard
        title="Results published"
        id="results"
        icon={GraduationCap}
        color="violet"
        value={`${String(publication.published)} / ${String(publication.total)}`}
        href="#sections"
      >
        Across your rosters
      </KpiCard>
      <KpiCard
        title="Assigned sections"
        icon={School}
        color="blue"
        value={sections.length}
        href="#sections"
      >
        {publication.total} enrolled seats
      </KpiCard>
      <Agenda
        id="today"
        title="Today’s classes"
        sessions={todayClasses}
        caption={day(data.today)}
        empty="Check your assigned sections or select another term."
      />
      <section className="panel col-span-full wide:col-span-6" id="attendance">
        <div className="section-head">
          <h2 className="subheading">Incomplete attendance</h2>
          <StatusBadge icon={Clock3}>{incompleteAttendanceCount} pending</StatusBadge>
        </div>
        {incompleteAttendanceCount ? (
          <>
            <ul className="divide-y divide-line" id="missing" aria-label="Missing sheets">
              {incompleteAttendance.map((item, index) => (
                <li
                  key={`${item.id}-${item.date}-${String(item.startMin)}`}
                  className={`flex flex-wrap items-center justify-between gap-1 px-5 py-3 text-sm ${index >= 3 && !showAll ? 'hidden print:flex' : ''}`}
                >
                  <span className="font-medium">
                    {item.code} · {item.section}{' '}
                    <span className="font-normal text-muted">{item.title}</span>
                  </span>
                  <time className="text-xs text-muted" dateTime={item.date}>
                    {day(item.date)} · {clock(item.startMin)}
                  </time>
                </li>
              ))}
            </ul>
            {incompleteAttendanceCount > 3 && (
              <button
                type="button"
                className="text-link w-full rounded-b-xl border-t border-line text-sm hover:bg-canvas"
                aria-controls="missing"
                aria-expanded={showAll}
                onClick={() => {
                  setShowAll(!showAll);
                }}
              >
                {showAll
                  ? 'Show fewer sheets'
                  : `Show all ${String(incompleteAttendanceCount)} sheets`}
              </button>
            )}
          </>
        ) : (
          <EmptyState title="All caught up" icon={CalendarCheck}>
            No missing sheets for classes that have started.
          </EmptyState>
        )}
      </section>
      <section id="sections" className="col-span-full">
        <h2 className="subheading mb-3">My sections</h2>
        {sections.length ? (
          <div className="grid gap-4 md:grid-cols-2 wide:gap-6">
            {sections.map((row) => (
              <article key={row.id} className="panel p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-action">
                      {row.code} · Section {row.section}
                    </p>
                    <h3 className="mt-1 font-semibold">{row.title}</h3>
                  </div>
                  {row.published && row.published === row.occupied ? (
                    <StatusBadge tone="good">Results published</StatusBadge>
                  ) : (
                    <StatusBadge icon={Clock3}>
                      {row.published} / {row.occupied} published
                    </StatusBadge>
                  )}
                </div>
                <div className="mt-5 mb-2 flex justify-between gap-2 text-sm text-muted">
                  <span className="inline-flex items-center gap-2">
                    <Users size={16} />
                    Seats occupied
                  </span>
                  <span>
                    <strong className="text-ink">{row.occupied}</strong> / {row.capacity}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-line/70">
                  <div
                    className="h-full rounded-full bg-action"
                    style={{ width: `${String((100 * row.occupied) / row.capacity)}%` }}
                  />
                </div>
                <div className="mt-2 -mb-2">
                  <RosterButton row={row} />
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="panel">
            <EmptyState title="No assigned sections" icon={School}>
              Select a different term or ask your department to confirm your teaching assignment.
            </EmptyState>
          </div>
        )}
      </section>
    </>
  );
}

type Student = View<'STUDENT'>;
const windows = {
  OPEN: 'Open',
  CLOSED: 'Closed',
  UPCOMING: 'Upcoming',
  UNSCHEDULED: 'Not scheduled',
};
function WindowStatus({ data }: { data: Student }) {
  const { status, opensAt, closesAt } = data.enrollmentWindow;
  const when = status === 'UPCOMING' ? opensAt : closesAt;
  return (
    <div className="grid gap-1">
      <span className={`inline-flex items-center gap-1 ${status === 'OPEN' ? 'text-action' : ''}`}>
        {status === 'OPEN' ? <CircleCheck size={14} /> : <Clock3 size={14} />}Enrollment:{' '}
        {windows[status]}
      </span>
      {when && (
        <time dateTime={when} className="text-xs">
          {status === 'OPEN' ? 'Closes' : status === 'CLOSED' ? 'Closed' : 'Opens'}{' '}
          {stamp(when, data.term?.timezone)}
        </time>
      )}
    </div>
  );
}

function Evidence({
  row,
  threshold,
  close,
}: {
  row: Attendance;
  threshold: string | null;
  close: () => void;
}) {
  return (
    <Dialog title="Attendance evidence" close={close} drawer>
      <RecordPage
        title={row.title}
        subtitle={`${row.code} · Section ${row.section}`}
        status={
          row.belowThreshold ? (
            <StatusBadge tone="danger">Short attendance</StatusBadge>
          ) : (
            <StatusBadge tone="good">On track</StatusBadge>
          )
        }
        overview={
          <div className="grid gap-2 text-sm">
            <p>
              {row.present} present · {row.total - row.present} absent · {row.total} recorded
              meetings
            </p>
            <p>
              Attendance: <strong>{row.display}</strong> · Required: {threshold}%
            </p>
            <p className="text-muted">
              Only saved meetings during your enrollment count toward attendance.
            </p>
          </div>
        }
        showHistory
        history={
          <>
            <p className="mb-3 text-sm text-muted">
              {row.present} of {row.total} present · {row.display} · Minimum {threshold}%
            </p>
            <table className="data-table" aria-label="Dated attendance history">
              <thead>
                <tr>
                  <th scope="col">Meeting date</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {row.evidence.map((e) => (
                  <tr key={`${e.date}-${String(e.startMin)}`}>
                    <td>
                      <time dateTime={e.date}>{day(e.date, true)}</time>
                      <span className="block text-xs text-muted">{clock(e.startMin)}</span>
                    </td>
                    <td>
                      {e.status === 'PRESENT' ? (
                        <StatusBadge tone="good">Present</StatusBadge>
                      ) : (
                        <StatusBadge tone="danger">Absent</StatusBadge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        }
      />
    </Dialog>
  );
}

export function StudentDashboard({ data }: { data: Student }) {
  const [evidence, setEvidence] = useState<string>();
  const { attendance, threshold, nextClass, notices } = data;
  const selected = attendance.find((row) => row.id === evidence);
  return (
    <>
      <KpiCard
        title="Next class"
        icon={CalendarDays}
        color="blue"
        value={nextClass ? `${nextClass.code} · ${nextClass.section}` : 'None scheduled'}
        href="#agenda"
      >
        {nextClass ? (
          <>
            {nextClass.title}
            <br />
            {day(nextClass.date)} · {clock(nextClass.startMin)} · {nextClass.room}
          </>
        ) : (
          'View weekly agenda'
        )}
      </KpiCard>
      <KpiCard
        title="Credit load"
        id="enrollment"
        href={data.term ? `/student/enrollment?termId=${data.term.id}` : '/student/enrollment'}
        icon={BookOpen}
        value={`${String(data.creditLoad)} / ${data.creditCap === null ? '-' : String(data.creditCap)}`}
      >
        <WindowStatus data={data} />
      </KpiCard>
      <KpiCard
        title="Published GPA"
        id="results"
        icon={GraduationCap}
        color="violet"
        value={data.gpa}
      >
        CGPA <strong className="text-ink">{data.cgpa}</strong>
        {data.provisional && <span className="block">Provisional term</span>}
      </KpiCard>
      <KpiCard
        title="Unpaid fees"
        id="fees"
        icon={Wallet}
        color="amber"
        value={pkr(data.unpaidMinor)}
      >
        {data.unpaidMinor ? 'Outstanding this term' : 'No outstanding balance'}
      </KpiCard>
      {attendance
        .filter((row) => row.belowThreshold)
        .map((row) => (
          <div
            key={row.id}
            className="relative col-span-full flex flex-wrap items-center gap-3 rounded-xl border border-danger/30 bg-danger/5 px-5 py-4 text-danger"
          >
            <TriangleAlert size={23} aria-hidden />
            <div className="min-w-40 flex-1">
              <h2 className="font-semibold">Short attendance · {row.code}</h2>
              <p className="mt-0.5 text-sm">
                {row.title}: {row.display} ({row.present} of {row.total} present) · Minimum{' '}
                {threshold}%
              </p>
            </div>
            <button
              type="button"
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm font-semibold after:absolute after:inset-0 hover:underline"
              onClick={() => {
                setEvidence(row.id);
              }}
            >
              View evidence <ArrowRight size={16} />
            </button>
          </div>
        ))}
      <Agenda
        title="Weekly agenda"
        id="agenda"
        sessions={data.agenda}
        caption={`7 days from ${day(data.today)}`}
        empty="Your published classes and exams for the next seven days will appear here."
      />
      <section className="panel col-span-full wide:col-span-6" id="attendance">
        <div className="section-head">
          <h2 className="subheading">Course attendance</h2>
          {threshold && <span className="text-xs text-muted">Minimum {threshold}%</span>}
        </div>
        {attendance.length ? (
          <ul className="divide-y divide-line">
            {attendance.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className="flex min-h-11 w-full cursor-pointer flex-wrap items-center gap-2 rounded-lg px-5 py-4 text-left text-sm enabled:hover:bg-canvas/60 disabled:cursor-default"
                  disabled={!row.total}
                  onClick={() => {
                    setEvidence(row.id);
                  }}
                >
                  <span className="min-w-28 flex-1 font-medium">
                    {row.title}
                    <span className="mt-1 block text-xs font-normal text-muted">
                      {row.code} · {row.section}
                      {row.total > 0 && ` · ${String(row.present)} / ${String(row.total)} present`}
                    </span>
                  </span>
                  <StatusBadge
                    tone={!row.total ? 'neutral' : row.belowThreshold ? 'danger' : 'good'}
                  >
                    {row.display}
                  </StatusBadge>
                  {row.total > 0 && <ChevronRight size={15} className="text-muted" />}
                </button>
                <span className="hidden px-4 py-2 print:block">
                  {row.code} · {row.title} · {row.display}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No enrolled courses" icon={BookOpen}>
            Check the enrollment window or select another term.
          </EmptyState>
        )}
      </section>
      <section className="panel col-span-full" id="notices">
        <div className="section-head">
          <h2 className="subheading">Active notices</h2>
          <Megaphone size={18} className="text-action" />
        </div>
        {notices.length ? (
          <ul className="divide-y divide-line">
            {notices.map((n) => (
              <li key={n.id} className="p-5 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  <h3 className="font-semibold">{n.title}</h3>
                  <time dateTime={n.publishedAt} className="text-xs text-muted">
                    {stamp(n.publishedAt, data.term?.timezone)}
                  </time>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-muted">{n.body}</p>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No active notices" icon={Megaphone}>
            Check here for announcements from your university, department and sections.
          </EmptyState>
        )}
      </section>
      {selected && (
        <Evidence
          row={selected}
          threshold={threshold}
          close={() => {
            setEvidence(undefined);
          }}
        />
      )}
    </>
  );
}
