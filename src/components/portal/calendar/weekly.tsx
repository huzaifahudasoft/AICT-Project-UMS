import { CalendarDays, ChevronLeft, ChevronRight, Columns3, List, MapPin } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { EmptyState } from '@/components/ui/feedback';
import type { TimetableEntry } from '@/modules/calendar/dto';
import { useAccount } from '../shell';
import {
  Badge,
  clock,
  dateLabel,
  SlotActions,
  timeRange,
  weekdays,
  weekOf,
  type Term,
  type Tools,
} from './slot';

const desktop = () => window.matchMedia('(min-width: 768px)');
function subscribe(refresh: () => void) {
  const query = desktop();
  query.addEventListener('change', refresh);
  return () => {
    query.removeEventListener('change', refresh);
  };
}

function Lesson({
  entry,
  tools,
  grid,
  student,
  teacher,
}: {
  entry: TimetableEntry;
  tools: Tools;
  grid: boolean;
  student: boolean;
  teacher: boolean;
}) {
  if (teacher)
    return (
      <article
        aria-label={`${entry.courseTitle} · Section ${entry.section} · ${timeRange(entry)}`}
        className={
          grid
            ? 'week-slot rounded-lg border-l-[3px] border-action bg-action/6 p-3 text-xs'
            : 'm-3 rounded-xl bg-canvas/60 p-5 text-sm sm:m-4 sm:p-6'
        }
      >
        {!grid && <p className="mb-2 font-semibold text-action">{timeRange(entry)}</p>}
        <p className="font-semibold">{entry.courseTitle}</p>
        <p className="mt-2">Section {entry.section}</p>
        <p className="mt-2 text-muted">{entry.roomCode} · Class</p>
      </article>
    );
  if (student)
    return (
      <article
        aria-label={`${entry.courseTitle} · ${timeRange(entry)}`}
        className={
          grid
            ? 'week-slot rounded-lg border-l-[3px] border-action bg-action/6 p-3 text-xs'
            : 'm-3 rounded-xl bg-canvas/60 p-5 text-sm sm:m-4 sm:p-6'
        }
      >
        <p className="font-semibold">{entry.teacherName ?? 'Teacher unavailable'}</p>
        <p className="mt-2 wrap-anywhere">{entry.courseTitle}</p>
        <p className="mt-2 text-muted">{entry.roomCode} (Class)</p>
      </article>
    );
  const draft = entry.status === 'DRAFT';
  return (
    <article
      aria-label={`${entry.courseCode} · Section ${entry.section} · ${timeRange(entry)}`}
      className={
        grid
          ? `week-slot rounded-lg border-l-[3px] px-2 py-2 text-xs ${draft ? 'border-amber-500 bg-amber-500/10' : 'border-action bg-action/6'}`
          : 'flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-4 text-sm sm:px-5'
      }
    >
      <div className={`font-semibold ${grid ? 'text-ink' : 'text-action'}`}>{timeRange(entry)}</div>
      <div className={grid ? 'mt-1.5' : 'order-2 w-full sm:order-none sm:w-auto sm:flex-1'}>
        <div className="font-semibold">
          {entry.courseCode} <span className={grid ? 'sr-only' : ''}>· {entry.courseTitle}</span>
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-muted">
          <span>Section {entry.section}</span>
          <span className="inline-flex items-center gap-1">
            <MapPin size={13} aria-hidden />
            {entry.roomCode}
          </span>
        </div>
      </div>
      <div className={grid ? 'mt-2' : 'ml-auto'}>
        <Badge entry={entry} />
      </div>
      <div className={grid ? '' : 'order-last empty:hidden'}>
        <SlotActions entry={entry} tools={tools} />
      </div>
    </article>
  );
}

type Day = { name: string; date: string; today: boolean; entries: TimetableEntry[] };
function WeekGrid({
  days,
  tools,
  student,
  teacher,
}: {
  days: Day[];
  tools: Tools;
  student: boolean;
  teacher: boolean;
}) {
  const starts = days.flatMap((day) => day.entries.map((e) => e.startMin));
  const hours = new Set(starts);
  if (starts.length) {
    const first = Math.max(0, Math.floor(Math.min(...starts) / 60) - 1);
    const last = Math.min(23, Math.floor(Math.max(...starts) / 60) + 1);
    for (let hour = first; hour <= last; hour++) hours.add(hour * 60);
  }
  return (
    <div
      className="overflow-x-auto rounded-b-xl"
      role="region"
      aria-label="Weekly timetable"
      tabIndex={0}
    >
      <table aria-label="Week Grid" className="w-full min-w-[40rem] table-fixed text-left text-sm">
        <thead>
          <tr className="border-b border-line bg-canvas/70 text-center">
            <th scope="col" className="w-12 text-xs font-medium text-muted lg:w-20">
              Time
            </th>
            {days.map(({ name, date, today }) => (
              <th
                key={date}
                scope="col"
                className={`border-l border-line py-3 ${today ? 'bg-action/10 text-action' : ''}`}
              >
                <span className="block text-xs font-medium">
                  <span className="lg:hidden" aria-hidden>
                    {name.slice(0, 3)}
                  </span>
                  <span className="max-lg:sr-only">{name}</span>
                </span>
                <time
                  dateTime={date}
                  aria-current={today ? 'date' : undefined}
                  className="mt-1 block font-semibold"
                >
                  {dateLabel(date, false)}
                </time>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {[...hours]
            .sort((a, b) => a - b)
            .map((start) => (
              <tr key={start} className="h-16 align-top">
                <th scope="row" className="pt-3 text-center text-xs font-medium text-muted">
                  {clock(start)}
                </th>
                {days.map(({ date, today, entries }) => (
                  <td
                    key={date}
                    className={`border-l border-line p-0.5 lg:p-1.5 ${today ? 'bg-action/[.025]' : ''}`}
                  >
                    <div className="@container space-y-1">
                      {entries
                        .filter((e) => e.startMin === start)
                        .map((entry) => (
                          <Lesson
                            key={entry.id}
                            entry={entry}
                            tools={tools}
                            grid
                            student={student}
                            teacher={teacher}
                          />
                        ))}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

function Agenda({
  days,
  tools,
  student,
  teacher,
}: {
  days: Day[];
  tools: Tools;
  student: boolean;
  teacher: boolean;
}) {
  return (
    <section aria-label="Agenda List">
      {days
        .filter((day) => day.entries.length)
        .map(({ date, name, today, entries }) => (
          <section
            key={date}
            aria-label={`${name}, ${dateLabel(date)}`}
            className="border-b border-line last:border-0"
          >
            <h3 className="flex items-center gap-2 bg-canvas/70 px-4 py-3 text-sm font-semibold sm:px-5">
              <time dateTime={date} aria-current={today ? 'date' : undefined}>
                {name}, {dateLabel(date)}
              </time>
              {today && <span className="text-xs text-action">Today</span>}
            </h3>
            <div className="divide-y divide-line">
              {entries.map((entry) => (
                <Lesson
                  key={entry.id}
                  entry={entry}
                  tools={tools}
                  grid={false}
                  student={student}
                  teacher={teacher}
                />
              ))}
            </div>
          </section>
        ))}
    </section>
  );
}

export function Weekly({
  term,
  today,
  date,
  go,
  entries,
  tools,
}: {
  term: Term;
  today: string;
  date: string;
  go: (date: string) => void;
  entries: TimetableEntry[];
  tools: Tools;
}) {
  const { user } = useAccount();
  const student = user.role === 'STUDENT';
  const teacher = user.role === 'TEACHER';
  const large = useSyncExternalStore(
    subscribe,
    () => desktop().matches,
    () => true,
  );
  const [override, setOverride] = useState<boolean>();
  const grid = override ?? large;
  const monday = weekOf(date);
  const start = monday.toString();
  const end = monday.add({ days: 6 }).toString();
  const days = weekdays.map((name, index) => {
    const day = monday.add({ days: index }).toString();
    return {
      date: day,
      name,
      today: day === today,
      entries: entries
        .filter((e) => e.occurrences.includes(day))
        .sort((a, b) => a.startMin - b.startMin),
    };
  });
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-3 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-1 max-sm:w-full max-sm:justify-between">
          <button
            type="button"
            aria-label="Previous week"
            className="icon-button disabled:cursor-default"
            disabled={start <= term.startDate}
            onClick={() => {
              go(monday.subtract({ days: 1 }).toString());
            }}
          >
            <ChevronLeft size={18} />
          </button>
          <h2 aria-live="polite" className="text-sm font-semibold tracking-tight sm:text-base">
            {dateLabel(start, start.slice(0, 4) !== end.slice(0, 4))} – {dateLabel(end)}
          </h2>
          <button
            type="button"
            aria-label="Next week"
            className="icon-button disabled:cursor-default"
            disabled={end >= term.endDate}
            onClick={() => {
              go(monday.add({ weeks: 1 }).toString());
            }}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        {today >= term.startDate && today <= term.endDate && (
          <button
            className="secondary mr-auto px-3 text-[13px]"
            type="button"
            onClick={() => {
              go(today);
            }}
          >
            Today
          </button>
        )}
        <div
          role="group"
          aria-label="Class view"
          className="flex rounded-lg bg-canvas p-1 max-[350px]:w-full"
        >
          {(
            [
              ['Week Grid', Columns3, true],
              ['Agenda List', List, false],
            ] as const
          ).map(([name, Icon, value]) => (
            <button
              key={name}
              className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-xs font-semibold whitespace-nowrap text-muted aria-pressed:bg-surface aria-pressed:text-action aria-pressed:shadow-sm sm:px-3 sm:text-[13px]"
              type="button"
              aria-pressed={value === grid}
              onClick={() => {
                setOverride(value === large ? undefined : value);
              }}
            >
              <Icon size={16} aria-hidden />
              {name}
            </button>
          ))}
        </div>
      </div>
      {grid ? (
        <WeekGrid days={days} tools={tools} student={student} teacher={teacher} />
      ) : (
        <Agenda days={days} tools={tools} student={student} teacher={teacher} />
      )}
      {!days.some((d) => d.entries.length) && (
        <EmptyState icon={CalendarDays} title="No classes this week">
          {entries.length
            ? 'Choose another week to see scheduled classes.'
            : 'There are no classes on this calendar for the selected term.'}
        </EmptyState>
      )}
    </>
  );
}
