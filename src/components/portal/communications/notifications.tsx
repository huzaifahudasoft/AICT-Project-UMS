'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { z } from 'zod';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { api, messageOf, single } from '@/lib/auth/client';
import { useAccount } from '../shell';
import { timeZoneLabel, useTimeZone } from '@/lib/time/context';
import { date, inbox } from './types';
export function Notifications() {
  const { user, auth } = useAccount();
  const timeZone = useTimeZone();
  const cache = useQueryClient();
  const [unread, setUnread] = useState(false);
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['notifications', user.id, unread, page],
    queryFn: async ({ signal }) =>
      (
        await api(
          `notifications?unreadOnly=${String(unread)}&page=${String(page)}&pageSize=20`,
          single(inbox),
          { auth, signal },
        )
      ).data,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
  });
  const action = useMutation({
    mutationFn: async (id: string) =>
      api(
        id === 'all' ? 'notifications/read-all' : `notifications/${id}/read`,
        single(z.object({})),
        { method: 'POST', body: {}, auth },
      ),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ['notifications', user.id] });
    },
  });
  const home = `/${user.role.toLowerCase()}`;
  function target(kind: string) {
    if (kind === 'ANNOUNCEMENT_PUBLISHED') return `${home}/announcements`;
    if (user.role === 'STUDENT' && kind === 'ATTENDANCE_RISK') return '/student/attendance';
    if (user.role === 'STUDENT' && kind === 'RESULTS_PUBLISHED') return '/student/results';
    if (
      user.role === 'STUDENT' &&
      ['INVOICE_ISSUED', 'RECEIPT_POSTED', 'RECEIPT_REVERSED'].includes(kind)
    )
      return '/student/finance';
    if (
      ['CASE_UPDATED', 'CASE_DECIDED', 'WITHDRAWAL_APPROVED'].includes(kind) &&
      ['ADMIN', 'STUDENT'].includes(user.role)
    )
      return `${home}/cases`;
    if (kind === 'SCHEDULE_RELEASE') return `${home}/calendar`;
    if (kind === 'ENROLLMENT_CONFIRMED' && user.role === 'STUDENT') return '/student/enrollment';
    return null;
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="heading">Notifications</h1>
          <p className="text-muted">Your updates and reminders.</p>
        </div>
        <button
          className="secondary"
          disabled={action.isPending || !query.data?.unreadCount}
          onClick={() => {
            action.mutate('all');
          }}
        >
          Mark all read
        </button>
      </div>
      <div className="flex gap-2" role="group" aria-label="Notification filter">
        <button
          className={unread ? 'secondary' : 'primary'}
          aria-pressed={!unread}
          onClick={() => {
            setUnread(false);
            setPage(1);
          }}
        >
          All
        </button>
        <button
          className={unread ? 'primary' : 'secondary'}
          aria-pressed={unread}
          onClick={() => {
            setUnread(true);
            setPage(1);
          }}
        >
          Unread
        </button>
      </div>
      {action.error && <p role="alert">{messageOf(action.error)}</p>}
      {query.isPending ? (
        <LoadingSkeleton list />
      ) : query.error ? (
        <ErrorState
          error={query.error}
          retry={() => {
            void query.refetch();
          }}
        />
      ) : query.data.data.length === 0 ? (
        <div className="panel">
          <EmptyState title="No notifications">There are no notifications to show.</EmptyState>
        </div>
      ) : (
        <>
          <div className="grid gap-3">
            {query.data.data.map((n) => (
              <article
                key={n.id}
                className="panel flex flex-wrap items-center justify-between gap-3 p-4"
              >
                <div>
                  <h2 className="font-semibold">{n.title}</h2>
                  <p className="text-sm text-muted">
                    {date(n.createdAt, timeZone)} · {timeZoneLabel(timeZone)}
                  </p>
                  <StatusBadge>{n.readAt ? 'Read' : 'Unread'}</StatusBadge>
                </div>
                <div className="flex flex-wrap gap-2">
                  {target(n.kind) && (
                    <Link className="secondary" href={target(n.kind) ?? home}>
                      Open
                    </Link>
                  )}
                  {!n.readAt && (
                    <button
                      className="secondary"
                      disabled={action.isPending}
                      onClick={() => {
                        action.mutate(n.id);
                      }}
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <button
              className="secondary"
              disabled={page <= 1}
              onClick={() => {
                setPage(page - 1);
              }}
            >
              Previous
            </button>
            <span>Page {page}</span>
            <button
              className="secondary"
              disabled={page * query.data.pageSize >= query.data.total}
              onClick={() => {
                setPage(page + 1);
              }}
            >
              Next
            </button>
          </div>
        </>
      )}
    </div>
  );
}
