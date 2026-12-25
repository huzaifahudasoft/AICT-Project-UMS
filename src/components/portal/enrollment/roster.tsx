'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, RefreshCw, Search, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { api } from '@/lib/auth/client';
import { useTimeZone } from '@/lib/time/context';
import { rosterEntry } from '@/modules/enrollment/dto';
import { pageOf } from '../options';
import { useAccount } from '../shell';
import { timestamp } from './sections';

const pageSize = 10;
export function Roster({ offeringId }: { offeringId: string }) {
  const { user, auth, termId } = useAccount();
  const timeZone = useTimeZone();
  const [search, setSearch] = useState('');
  const [{ page, q }, update] = useState({ page: 1, q: '' });
  useEffect(() => {
    if (search.trim() === q) return;
    const timer = setTimeout(() => {
      update({ page: 1, q: search.trim() });
    }, 250);
    return () => {
      clearTimeout(timer);
    };
  }, [search, q]);
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ['roster', user.id, user.role, user.departmentId, termId, offeringId, q, page],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ q, page: String(page), pageSize: String(pageSize) });
      return api(`offerings/${offeringId}/roster?${params.toString()}`, pageOf(rosterEntry), {
        auth,
        signal,
      });
    },
    refetchInterval: 30_000,
    gcTime: 0,
  });
  const pages = Math.ceil((data?.meta.total ?? 0) / pageSize);
  return (
    <div className="wrap-anywhere">
      <div className="mb-3 flex items-center gap-2">
        <label className="relative flex min-w-0 flex-1 items-center">
          <Search
            size={16}
            aria-hidden
            className="pointer-events-none absolute left-3 text-muted"
          />
          <input
            className="control pl-10"
            role="searchbox"
            inputMode="search"
            aria-label="Search roster"
            placeholder="Name or roll number"
            maxLength={100}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
          />
        </label>
        <button
          className="icon-button"
          aria-label="Refresh roster"
          type="button"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          <RefreshCw size={17} className={isFetching ? 'motion-safe:animate-spin' : ''} />
        </button>
      </div>
      {error ? (
        <ErrorState error={error} retry={() => void refetch()} />
      ) : !data ? (
        <LoadingSkeleton list />
      ) : !data.data.length ? (
        <EmptyState title={q ? 'No students found' : 'No enrollments'} icon={Users}>
          {q ? 'Try another name or roll number.' : 'This section has no students yet.'}
        </EmptyState>
      ) : (
        <>
          <p role="status" className="mb-3 text-xs text-muted">
            {data.meta.total} {data.meta.total === 1 ? 'student' : 'students'}
            {q && ' found'} · Campus time
          </p>
          <table
            aria-label="Section roster"
            className="block w-full table-fixed text-left text-[13px] sm:table"
          >
            <thead className="hidden bg-canvas text-xs text-muted sm:table-header-group">
              <tr className="[&>th]:px-2 [&>th]:py-2 [&>th]:font-medium">
                <th scope="col">Student</th>
                <th scope="col">Enrolled at</th>
                <th scope="col" className="text-right">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="block divide-y divide-line sm:table-row-group">
              {data.data.map((r) => (
                <tr
                  key={r.enrollmentId}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 py-3 sm:table-row sm:[&>*]:px-2 sm:[&>*]:py-3"
                >
                  <th scope="row" className="font-semibold">
                    {r.fullName}
                    <span className="block text-xs font-normal text-muted">{r.rollOrEmpId}</span>
                  </th>
                  <td className="text-xs text-muted max-sm:col-span-full max-sm:row-start-2">
                    <time dateTime={r.enrolledAt}>{timestamp(r.enrolledAt, timeZone)}</time>
                  </td>
                  <td className="text-right">
                    {r.status === 'ENROLLED' ? (
                      <StatusBadge tone="good">Enrolled</StatusBadge>
                    ) : (
                      <StatusBadge>Withdrawn</StatusBadge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pages > 1 && (
            <div className="flex items-center justify-between gap-2 border-t border-line pt-2 text-sm">
              <button
                className="icon-button"
                aria-label="Previous roster page"
                disabled={page === 1}
                type="button"
                onClick={() => {
                  update({ q, page: page - 1 });
                }}
              >
                <ChevronLeft size={17} />
              </button>
              Page {page} of {pages}
              <button
                className="icon-button"
                aria-label="Next roster page"
                disabled={page >= pages}
                type="button"
                onClick={() => {
                  update({ q, page: page + 1 });
                }}
              >
                <ChevronRight size={17} />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

type Section = { id: string; code: string; section: string; title: string };
export function RosterButton({ row, compact = false }: { row: Section; compact?: boolean }) {
  const [visible, show] = useState(false);
  const label = `${row.code} · Section ${row.section}`;
  return (
    <>
      <button
        className="text-link inline-flex items-center gap-1.5 print:hidden"
        type="button"
        aria-label={`View roster for ${label}`}
        aria-haspopup="dialog"
        onClick={() => {
          show(true);
        }}
      >
        <Users size={16} aria-hidden />
        {compact ? 'Roster' : 'View roster'}
      </button>
      {visible && (
        <Dialog
          title="Section roster"
          close={() => {
            show(false);
          }}
          drawer
        >
          <h3 className="font-semibold wrap-anywhere">{label}</h3>
          <p className="mt-1 mb-4 text-sm text-muted wrap-anywhere">{row.title}</p>
          <Roster offeringId={row.id} />
        </Dialog>
      )}
    </>
  );
}
