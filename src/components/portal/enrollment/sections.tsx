import { useIsMutating } from '@tanstack/react-query';
import { CalendarDays, Clock3, FileText, Search, Users } from 'lucide-react';
import { useState } from 'react';
import { EmptyState, StatusBadge } from '@/components/ui/feedback';
import { campusTimeZone } from '@/lib/time';
import { useTimeZone } from '@/lib/time/context';
import type {
  BlockingReason,
  EligibleSection,
  OwnEnrollment,
  Schedule,
} from '@/modules/enrollment/dto';
import { dateLabel, timeRange, weekdays } from '../calendar/slot';

const reasons: Record<BlockingReason, string> = {
  PROGRAM_MISMATCH: 'Different program',
  SEMESTER_MISMATCH: 'Different semester',
  WINDOW_CLOSED: 'Registration closed',
  CAPACITY_REACHED: 'Section full',
  CREDIT_CAP_EXCEEDED: 'Exceeds credit limit',
  ALREADY_ENROLLED: 'Already enrolled',
  DUPLICATE_COURSE: 'Enrolled in another section',
  WITHDRAWN_TERM_ATTEMPT: 'Withdrawn this term',
  SCHEDULE_CONFLICT: 'Schedule conflict',
};

export function timestamp(value: string, timeZone = campusTimeZone) {
  return new Date(value).toLocaleString('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ScheduleSummary({ slots }: { slots: Schedule[] }) {
  if (!slots.length) return <span className="text-sm text-muted">No published times</span>;
  return (
    <ul className="grid gap-1.5 text-[13px] text-muted">
      {slots.map((slot, i) => {
        const weekly = slot.kind === 'CLASS';
        const Icon = weekly ? CalendarDays : FileText;
        return (
          <li key={i} className="flex items-start gap-2">
            <Icon size={15} aria-hidden className="mt-0.5 shrink-0" />
            <span>
              {weekly
                ? weekdays[slot.weekday - 1]
                : `${slot.kind === 'MIDTERM' ? 'Midterm' : 'Final'} · ${dateLabel(slot.date, false)}`}
              {' · '}
              <span className="whitespace-nowrap tabular-nums text-ink">{timeRange(slot)}</span>
              {' · '}
              {slot.roomCode}
              {weekly && (
                <span className="block text-xs">
                  {dateLabel(slot.effectiveFrom)} – {dateLabel(slot.effectiveTo)}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Course({ row }: { row: EligibleSection | OwnEnrollment }) {
  return (
    <div className="grid gap-1 text-sm font-normal">
      <span className="text-xs font-semibold text-action">
        {row.courseCode} · Section {row.section}
      </span>
      <strong className="text-base font-semibold">{row.courseTitle}</strong>
      <span className="text-muted">
        {row.teacherName} · {row.credits} {row.credits === 1 ? 'credit' : 'credits'}
      </span>
    </div>
  );
}

export function EligibleSections({
  rows,
  enroll,
}: {
  rows: EligibleSection[];
  enroll: (row: EligibleSection) => void;
}) {
  const pending = useIsMutating({ mutationKey: ['enroll'] }) > 0;
  const [search, setSearch] = useState('');
  const [available, setAvailable] = useState(false);
  const query = search.trim().toLowerCase();
  const filtered = rows.filter(
    (r) =>
      (!available || !r.blockingReasons.length) &&
      [r.courseCode, r.courseTitle, r.teacherName, r.section].some((s) =>
        s.toLowerCase().includes(query),
      ),
  );
  return (
    <section className="panel" aria-labelledby="sections">
      <div className="section-head max-md:py-3 md:gap-x-4">
        <h2 className="subheading mr-auto max-sm:text-base" id="sections">
          Eligible Sections{' '}
          <span className="text-sm font-normal text-muted">({filtered.length})</span>
        </h2>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm max-sm:text-xs">
          <input
            type="checkbox"
            className="size-4 accent-action"
            checked={available}
            onChange={(e) => {
              setAvailable(e.target.checked);
            }}
          />
          Available only
        </label>
        <label className="relative flex items-center max-md:w-full">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 text-muted"
            aria-hidden
          />
          <input
            className="control pl-10 md:w-55"
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
            maxLength={100}
            placeholder="Course or teacher"
            aria-label="Search sections"
          />
        </label>
      </div>
      {!filtered.length ? (
        <EmptyState title={rows.length ? 'No matching sections' : 'No published sections'}>
          {rows.length
            ? 'Try another course name or clear your filters.'
            : 'Sections will appear after publication.'}
        </EmptyState>
      ) : (
        <table
          className="block w-full table-fixed text-left text-sm lg:table"
          aria-label="Eligible Sections"
        >
          <thead className="hidden bg-canvas/70 text-xs text-muted lg:table-header-group">
            <tr className="[&>th]:px-5 [&>th]:py-3 [&>th]:font-medium">
              <th scope="col" className="w-[26%]">
                Course & teacher
              </th>
              <th scope="col" className="w-[34%]">
                Classes & exams
              </th>
              <th scope="col" className="w-[18%]">
                Seats
              </th>
              <th scope="col" className="text-right">
                Registration
              </th>
            </tr>
          </thead>
          <tbody className="block divide-y divide-line lg:table-row-group">
            {filtered.map((row) => {
              const { remainingSeats, blockingReasons, offeringId } = row;
              const blocked = blockingReasons.length > 0;
              return (
                <tr
                  key={offeringId}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 p-5 sm:grid-cols-[1fr_minmax(0,1.3fr)] lg:table-row lg:[&>*]:px-5 lg:[&>*]:py-5"
                >
                  <th scope="row">
                    <Course row={row} />
                  </th>
                  <td className="max-sm:col-span-full">
                    <ScheduleSummary slots={row.schedule} />
                  </td>
                  <td className="max-sm:col-start-2 max-sm:row-start-1 max-sm:text-right max-sm:text-xs">
                    <span
                      className={`flex items-center gap-1.5 font-semibold ${remainingSeats ? 'text-ink' : 'text-danger'}`}
                    >
                      <Users size={16} aria-hidden />
                      {remainingSeats} {remainingSeats === 1 ? 'seat' : 'seats'} left
                    </span>
                    <span className="mt-1 block text-xs text-muted">
                      {row.occupied} / {row.capacity} filled
                    </span>
                  </td>
                  <td className="max-sm:col-span-full">
                    <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end lg:flex-col lg:items-end">
                      <div
                        className="flex flex-wrap gap-1.5 empty:hidden sm:justify-end"
                        id={`reasons-${offeringId}`}
                      >
                        {blockingReasons.map((code) => (
                          <StatusBadge
                            key={code}
                            tone={
                              code === 'ALREADY_ENROLLED'
                                ? 'good'
                                : code === 'SCHEDULE_CONFLICT' || code === 'CREDIT_CAP_EXCEEDED'
                                  ? 'danger'
                                  : 'neutral'
                            }
                          >
                            {reasons[code]}
                          </StatusBadge>
                        ))}
                      </div>
                      <button
                        type="button"
                        className={
                          blocked
                            ? 'secondary disabled:cursor-not-allowed disabled:bg-canvas'
                            : 'primary max-sm:w-full'
                        }
                        aria-label={`Enroll in ${row.courseCode} · Section ${row.section}`}
                        aria-describedby={blocked ? `reasons-${offeringId}` : undefined}
                        aria-haspopup="dialog"
                        disabled={blocked || pending}
                        onClick={() => {
                          enroll(row);
                        }}
                      >
                        Enroll
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function MyEnrollments({
  rows,
  withdraw,
}: {
  rows: OwnEnrollment[];
  withdraw?: (row: OwnEnrollment) => void;
}) {
  const timeZone = useTimeZone();
  if (!rows.length)
    return (
      <EmptyState title="No enrollments this term">
        Your registered sections will appear here.
      </EmptyState>
    );
  return (
    <ul className="divide-y divide-line">
      {rows.map((row) => (
        <li
          key={row.id}
          className="grid min-w-0 items-center gap-4 p-5 sm:grid-cols-2 lg:grid-cols-[1fr_1.3fr_1fr]"
        >
          <div>
            <Course row={row} />
            <p className="mt-2 text-xs text-muted">
              {row.termCode} ·{' '}
              <time dateTime={row.enrolledAt}>{timestamp(row.enrolledAt, timeZone)}</time>
            </p>
          </div>
          <ScheduleSummary slots={row.schedule} />
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-1 lg:flex-col lg:items-end">
            {row.status === 'ENROLLED' ? (
              <StatusBadge tone="good">Enrolled</StatusBadge>
            ) : (
              <StatusBadge>Withdrawn</StatusBadge>
            )}
            {row.pendingCaseNo ? (
              <StatusBadge icon={Clock3}>Withdrawal pending · {row.pendingCaseNo}</StatusBadge>
            ) : row.canRequestWithdrawal && withdraw ? (
              <button
                className="text-link"
                type="button"
                aria-haspopup="dialog"
                onClick={() => {
                  withdraw(row);
                }}
              >
                Request withdrawal
              </button>
            ) : row.status === 'ENROLLED' && row.termStatus === 'ACTIVE' ? (
              <span className="text-xs text-muted">Results published</span>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
