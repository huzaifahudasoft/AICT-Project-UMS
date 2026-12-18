'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock3, FileText, Plus, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/feedback';
import { Saved } from '@/components/ui/form';
import { expandWeeklySlots, utcToCampus } from '@/lib/time';
import { timetableEntry, type SlotDto } from '@/modules/calendar/dto';
import { allPages } from '../options';
import { useAccount } from '../shell';
import { Datesheet } from './datesheet';
import { SlotDialog } from './editor';
import { dateLabel, weekOf, type Change, type Term } from './slot';
import { Weekly } from './weekly';

const tabs = [
  { label: 'Weekly Classes', Icon: CalendarDays },
  { label: 'Midterm / Final Datesheet', Icon: FileText },
];
const messages = {
  create: 'Draft slot created.',
  edit: 'Draft slot saved.',
  publish: 'Slot published.',
  replace: 'Replacement published.',
  cancel: 'Slot cancelled.',
};

export function CalendarWorkspace({ now }: { now: string }) {
  const { info, termId, user } = useAccount();
  const term = info.terms.find((t) => (termId ? t.id === termId : t.status === 'ACTIVE'));
  if (!term)
    return (
      <div className="panel">
        <EmptyState title="No active term" icon={CalendarDays}>
          {info.terms.length
            ? `Choose an academic term to open the ${user.role === 'STUDENT' ? 'timetable' : 'calendar'}.`
            : `The ${user.role === 'STUDENT' ? 'timetable' : 'calendar'} will be available when a term is added.`}
        </EmptyState>
      </div>
    );
  return <Calendar key={term.id} term={term} today={utcToCampus(now, term.timezone).date} />;
}

function Calendar({ term, today }: { term: Term; today: string }) {
  const { user, auth, info } = useAccount();
  const cache = useQueryClient();
  const [tab, setTab] = useState(0);
  const [date, go] = useState(
    today < term.startDate || today > term.endDate ? term.startDate : today,
  );
  const [change, open] = useState<Change | null>(null);
  const [notice, setNotice] = useState('');
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ['calendar', user.id, user.role, user.departmentId, user.capabilities, term.id],
    queryFn: ({ signal }) =>
      allPages(`calendar?termId=${term.id}&include=labels`, timetableEntry, auth, signal),
    refetchInterval: 60_000,
    gcTime: 0,
  });
  const publish = user.role === 'ADMIN' && user.capabilities.includes('calendar.publish');
  const draft = user.role === 'STAFF' && user.capabilities.includes('calendar.draft');
  const tools = term.status !== 'CLOSED' && (draft || publish) ? { publish, open } : null;
  const entries = data?.filter((e) => e.status === 'DRAFT' || e.status === 'PUBLISHED') ?? [];
  const classes = entries.filter((e) => e.kind === 'CLASS');
  const exams = entries.filter((e) => e.kind !== 'CLASS');
  const monday = weekOf(date);
  const start = monday.toString();
  const end = monday.add({ days: 6 }).toString();
  const otherDrafts = classes.filter(
    (e) => e.status === 'DRAFT' && !e.occurrences.some((d) => d >= start && d <= end),
  );

  function saved(slot: SlotDto) {
    if (!change) return;
    setNotice(messages[change.action]);
    open(null);
    setTab(slot.kind === 'CLASS' ? 0 : 1);
    if (slot.kind === 'CLASS' && change.action !== 'cancel') {
      const dates = expandWeeklySlots(slot);
      if (!dates.some((d) => d >= start && d <= end)) go(dates[0] ?? slot.effectiveFrom);
    }
    for (const key of ['calendar', 'dashboard', 'catalog'])
      void cache.invalidateQueries({ queryKey: [key] });
  }

  return (
    <div className="wrap-anywhere">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 md:mb-6">
        <div>
          <span className="hidden text-sm print:block">
            {info.institution === 'Campus Atlas' ? 'UMS' : info.institution}
          </span>
          <h1 className="heading max-md:text-2xl">
            {user.role === 'STUDENT'
              ? 'Timetable'
              : user.role === 'TEACHER'
                ? 'Classes'
                : 'Calendar'}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
            {draft && <span>{info.department} ·</span>}
            <span>
              {user.role === 'TEACHER' && 'Classes · '}
              {term.code}
              {term.status === 'CLOSED' && ' (closed)'}
            </span>
            {user.role !== 'STUDENT' && user.role !== 'TEACHER' && (
              <span className="inline-flex items-center gap-1.5">
                <Clock3 size={14} aria-hidden />
                {term.timezone}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          <button
            type="button"
            className="icon-button"
            title={user.role === 'STUDENT' ? 'Refresh timetable' : 'Refresh calendar'}
            aria-label={user.role === 'STUDENT' ? 'Refresh timetable' : 'Refresh calendar'}
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            <RefreshCw size={17} className={isFetching ? 'motion-safe:animate-spin' : ''} />
          </button>
          {tools && (
            <button
              type="button"
              className="primary"
              disabled={!data || !!error}
              onClick={() => {
                open({ action: 'create' });
              }}
            >
              <Plus size={18} aria-hidden />
              Create Draft Slot
            </button>
          )}
        </div>
      </div>
      <Saved
        message={notice}
        dismiss={() => {
          setNotice('');
        }}
      />
      {error ? (
        <ErrorState error={error} retry={() => void refetch()} />
      ) : !data ? (
        <LoadingSkeleton list />
      ) : (
        <div className="panel">
          <div
            role="tablist"
            aria-label={user.role === 'STUDENT' ? 'Timetable' : 'Calendar'}
            className="flex items-stretch gap-2 border-b border-line px-3 pt-1 sm:gap-5 sm:px-5 print:hidden"
            onKeyDown={(event) => {
              const index = { ArrowRight: 1 - tab, ArrowLeft: 1 - tab, Home: 0, End: 1 }[event.key];
              if (index === undefined) return;
              event.preventDefault();
              setTab(index);
              event.currentTarget.querySelectorAll('button')[index]?.focus();
            }}
          >
            {tabs.map(({ label, Icon }, i) => (
              <button
                key={label}
                type="button"
                role="tab"
                id={`tab-${String(i)}`}
                aria-controls={`view-${String(i)}`}
                aria-selected={i === tab}
                tabIndex={i === tab ? 0 : -1}
                className="flex min-h-14 cursor-pointer items-center justify-center gap-2 border-b-2 border-transparent px-1 py-2 text-sm font-medium text-muted max-sm:flex-1 max-sm:text-[13px] aria-selected:border-action aria-selected:font-semibold aria-selected:text-action"
                onClick={() => {
                  setTab(i);
                }}
              >
                <Icon size={17} className="shrink-0 max-sm:hidden" aria-hidden />
                {label}
              </button>
            ))}
          </div>
          <div id="view-0" role="tabpanel" aria-labelledby="tab-0" hidden={tab !== 0}>
            <Weekly term={term} date={date} today={today} go={go} entries={classes} tools={tools} />
            {otherDrafts.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 border-t border-line px-4 text-sm print:hidden">
                <span className="text-muted">Drafts in other weeks</span>
                {otherDrafts.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    className="text-link"
                    onClick={() => {
                      go(e.occurrences[0] ?? e.effectiveFrom);
                    }}
                  >
                    {e.courseCode} · {e.section} ·{' '}
                    {dateLabel(e.occurrences[0] ?? e.effectiveFrom, false)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div id="view-1" role="tabpanel" aria-labelledby="tab-1" hidden={tab !== 1}>
            {tab === 1 && <Datesheet entries={exams} tools={tools} />}
          </div>
        </div>
      )}
      {tools && change && (
        <SlotDialog
          change={change}
          term={term}
          entries={entries}
          date={date}
          exams={tab === 1}
          close={() => {
            open(null);
          }}
          saved={saved}
        />
      )}
    </div>
  );
}
