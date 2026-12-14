'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  CalendarDays,
  ChevronDown,
  Clock3,
  LockKeyhole,
  RefreshCw,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { Saved } from '@/components/ui/form';
import { api, single } from '@/lib/auth/client';
import {
  eligibleOfferings,
  ownEnrollment,
  type EligibleOfferings,
  type EligibleSection,
  type OwnEnrollment,
} from '@/modules/enrollment/dto';
import { allPages } from '../options';
import { useAccount } from '../shell';
import { EnrollDialog, WithdrawalDialog } from './actions';
import { EligibleSections, MyEnrollments, timestamp } from './sections';

function Registration({ data }: { data: EligibleOfferings }) {
  const {
    currentCredits,
    creditCap,
    window: { status, opensAt, closesAt, timezone },
  } = data;
  return (
    <section
      className="panel grid gap-4 p-5 md:grid-cols-[1.5fr_1fr] md:gap-6"
      aria-label="Term registration"
    >
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">Registration window</h2>
          {status === 'OPEN' ? (
            <StatusBadge tone="good">Open</StatusBadge>
          ) : status === 'UPCOMING' ? (
            <StatusBadge icon={CalendarClock}>Upcoming</StatusBadge>
          ) : (
            <StatusBadge icon={LockKeyhole}>Closed</StatusBadge>
          )}
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted">
          {opensAt && closesAt ? (
            <>
              <span>
                Opens{' '}
                <time className="font-medium text-ink" dateTime={opensAt}>
                  {timestamp(opensAt, timezone)}
                </time>
              </span>
              <span>
                Closes{' '}
                <time className="font-medium text-ink" dateTime={closesAt}>
                  {timestamp(closesAt, timezone)}
                </time>
              </span>
            </>
          ) : (
            'No registration window is scheduled for your program.'
          )}
        </div>
      </div>
      <div className="grid content-center gap-3 border-line max-md:border-t max-md:pt-4 md:border-l md:pl-6">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="load" className="font-semibold">
            Credit load
          </h2>
          <span className="text-sm text-muted tabular-nums" aria-live="polite">
            <strong className="text-lg text-ink">
              {currentCredits} / {creditCap}
            </strong>{' '}
            credits
          </span>
        </div>
        <div
          role="progressbar"
          aria-labelledby="load"
          aria-valuenow={currentCredits}
          aria-valuemax={creditCap}
          aria-valuemin={0}
          className="h-2.5 rounded-full bg-line/75"
        >
          <div
            className="h-full rounded-full bg-action motion-safe:transition-[width]"
            style={{ width: `${String(Math.min(100, (currentCredits * 100) / creditCap))}%` }}
          />
        </div>
      </div>
    </section>
  );
}

function refreshDelay(data?: EligibleOfferings | null) {
  const window = data?.window;
  const next =
    window?.status === 'OPEN'
      ? window.closesAt
      : window?.status === 'UPCOMING'
        ? window.opensAt
        : null;
  const ms = next ? Date.parse(next) - Date.now() : 0;
  return ms > 0 ? Math.min(ms + 50, 30_000) : 30_000;
}

export function EnrollmentWorkspace() {
  const { user, auth, info, termId } = useAccount();
  const term = info.terms.find((t) => (termId ? t.id === termId : t.status === 'ACTIVE'));
  const historical = term?.status === 'CLOSED';
  const cache = useQueryClient();
  const [notice, setNotice] = useState('');
  const [target, open] = useState<EligibleSection | OwnEnrollment | null>(null);
  const receipt = useRef<HTMLDivElement>(null);
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ['enrollment', user.id, user.role, user.programId, user.semesterNo, term?.id],
    queryFn: async ({ signal }) => {
      const [eligible, records] = await Promise.all([
        historical
          ? null
          : api('enrollments/eligible', single(eligibleOfferings), { auth, signal }),
        allPages(
          historical ? `my/enrollments?termId=${term.id}` : 'my/enrollments',
          ownEnrollment,
          auth,
          signal,
        ),
      ]);
      return { registration: eligible?.data, records };
    },
    gcTime: 0,
    refetchInterval: (query) => refreshDelay(query.state.data?.registration),
  });
  const registration = data?.registration;
  const code = registration?.termCode ?? term?.code;
  const current =
    data?.records.filter((r) => historical || r.termId === registration?.termId) ?? [];
  const previous = historical
    ? []
    : (data?.records.filter((r) => r.termId !== registration?.termId) ?? []);
  useEffect(() => {
    if (notice) receipt.current?.focus();
  }, [notice]);
  function refresh() {
    for (const key of [
      'enrollment',
      'roster',
      'calendar',
      'dashboard',
      'catalog',
      'registry',
      'notifications',
    ])
      void cache.invalidateQueries({ queryKey: [key] });
  }
  const actions = {
    close: () => {
      open(null);
    },
    refresh,
    saved: (message: string) => {
      open(null);
      setNotice(message);
      refresh();
    },
  };
  const select = (row: EligibleSection | OwnEnrollment) => {
    setNotice('');
    open(row);
  };
  return (
    <div className="wrap-anywhere">
      <div className="mb-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 md:mb-6">
        <h1 className="heading max-md:text-2xl">Enrollment</h1>
        <p className="col-span-full col-start-1 row-start-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted lg:col-span-1">
          {code && <span>{code} ·</span>}
          {info.program && <span>{info.program} ·</span>}
          {!historical && <span>Semester {user.semesterNo} ·</span>}
          <span className="inline-flex items-center gap-1.5">
            <Clock3 size={14} aria-hidden />
            {registration?.window.timezone ?? term?.timezone}
          </span>
        </p>
        <div className="col-start-2 row-start-1 flex items-center gap-2 lg:row-span-2">
          <button
            className="icon-button"
            type="button"
            aria-label="Refresh enrollment"
            title="Refresh enrollment"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            <RefreshCw size={17} className={isFetching ? 'motion-safe:animate-spin' : ''} />
          </button>
          <Link
            href={termId ? `/student/calendar?termId=${termId}` : '/student/calendar'}
            className="secondary max-sm:px-2"
            title="View calendar"
          >
            <CalendarDays aria-hidden size={17} />
            <span className="max-sm:sr-only">View calendar</span>
          </Link>
        </div>
      </div>
      {notice && (
        <div tabIndex={-1} ref={receipt}>
          <Saved
            message={notice}
            dismiss={() => {
              setNotice('');
            }}
          />
        </div>
      )}
      {error ? (
        <ErrorState error={error} retry={() => void refetch()} />
      ) : !data ? (
        <LoadingSkeleton list />
      ) : (
        <div className="grid gap-5">
          {historical ? (
            <div className="panel flex flex-wrap items-center justify-between gap-2 px-5 py-3">
              <StatusBadge icon={LockKeyhole}>Closed term · Read-only</StatusBadge>
              <Link className="text-link inline-flex items-center" href="/student/enrollment">
                Current registration
              </Link>
            </div>
          ) : registration?.termId ? (
            <>
              <Registration data={registration} />
              <EligibleSections rows={registration.offerings} enroll={select} />
            </>
          ) : (
            <div className="panel">
              <EmptyState title="No active term" icon={CalendarDays}>
                Registration is closed. Previous enrollments remain available.
              </EmptyState>
            </div>
          )}
          {(historical || registration?.termId) && (
            <section className="panel" aria-labelledby="mine">
              <div className="section-head">
                <h2 id="mine" className="subheading">
                  My Enrollments
                </h2>
                <span className="text-sm text-muted">{code}</span>
              </div>
              <MyEnrollments rows={current} withdraw={select} />
            </section>
          )}
          {!!previous.length && (
            <details className="panel group" open={!registration?.termId}>
              <summary className="subheading flex min-h-16 cursor-pointer list-none items-center justify-between px-5 [&::-webkit-details-marker]:hidden">
                Enrollment history ({previous.length}){' '}
                <ChevronDown size={18} className="group-open:rotate-180" aria-hidden />
              </summary>
              <div className="border-t border-line">
                <MyEnrollments rows={previous} />
              </div>
            </details>
          )}
        </div>
      )}
      {target &&
        ('id' in target ? (
          <WithdrawalDialog row={target} {...actions} />
        ) : (
          registration && <EnrollDialog row={target} load={registration} {...actions} />
        ))}
    </div>
  );
}
