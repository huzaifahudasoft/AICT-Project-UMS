'use client';

import { useQuery } from '@tanstack/react-query';
import { CalendarDays, RefreshCw } from 'lucide-react';
import { useEffect } from 'react';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/feedback';
import { staffGrants } from '@/lib/auth';
import { api, leave, single } from '@/lib/auth/client';
import { roleLabels } from '@/modules/auth/policy';
import { dashboard } from '@/modules/reports/dto';
import { StudentDashboard, TeacherDashboard } from './academic';
import { AdminDashboard, CreateMenu } from './admin';
import { useAccount } from './shell';
import { StaffDashboard } from './staff';
import { StudentProfile } from './student-profile';

export function Dashboard() {
  const { auth, user, termId, info } = useAccount();
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ['dashboard', user.id, user.role, user.departmentId, user.capabilities, termId],
    gcTime: 0,
    refetchInterval: 60_000,
    queryFn: async ({ signal }) => {
      const { data } = await api(
        `dashboard${termId ? `?termId=${termId}` : ''}`,
        single(dashboard),
        { auth, signal },
      );
      if (data.role !== user.role || data.userId !== user.id) {
        leave(auth, true);
        throw new Error('Account changed');
      }
      if (
        data.role === 'STAFF' &&
        staffGrants.some(
          (grant) => user.capabilities.includes(grant) !== data.grants.includes(grant),
        )
      ) {
        void auth.cache?.invalidateQueries({ queryKey: ['me', user.id] });
      }
      return data;
    },
  });
  const ready = Boolean(data);
  useEffect(() => {
    if (ready && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [ready]);
  const refresh = () => {
    void refetch();
  };
  const term = info.terms.find((t) => (termId ? t.id === termId : t.status === 'ACTIVE'));
  return (
    <>
      <div className="mb-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 md:mb-6">
        <h1 className="heading max-md:text-2xl">{roleLabels[user.role]} portal</h1>
        <p className="col-span-full col-start-1 row-start-2 text-sm text-muted wrap-anywhere md:col-span-1">
          {user.role === 'STAFF' ? (
            <span>{data?.role === 'STAFF' ? data.department : info.department}</span>
          ) : (
            <span className={term ? 'hidden md:inline' : ''}>Welcome back, {user.fullName}.</span>
          )}
          {term && (
            <span className="md:hidden print:inline">
              {user.role === 'STAFF' ? ' · ' : ''}
              {term.code}
            </span>
          )}
        </p>
        <div className="col-start-2 row-start-1 flex items-center gap-3 md:row-span-2 md:row-start-1">
          {data && (
            <time
              className="mr-1 hidden items-center gap-2 text-sm text-muted lg:flex"
              dateTime={data.today}
            >
              <CalendarDays size={16} />
              {new Date(data.today).toLocaleDateString('en-GB', {
                timeZone: 'UTC',
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </time>
          )}
          <button
            type="button"
            className={user.role === 'ADMIN' ? 'icon-button max-md:hidden' : 'icon-button'}
            aria-label="Refresh dashboard"
            title="Refresh dashboard"
            disabled={isFetching}
            onClick={refresh}
          >
            <RefreshCw size={17} className={isFetching ? 'motion-safe:animate-spin' : ''} />
          </button>
          {user.role === 'ADMIN' && <CreateMenu />}
        </div>
      </div>
      {error ? (
        <ErrorState error={error} retry={refresh} />
      ) : !data ? (
        <LoadingSkeleton />
      ) : (
        <>
          {!data.term && (
            <div className="panel mb-6">
              <EmptyState title="No active term" icon={CalendarDays}>
                {info.terms.length
                  ? 'Select an available term to see its records.'
                  : 'Term records will appear once an Admin activates a term.'}
              </EmptyState>
            </div>
          )}
          <div className="workspace" key={data.term?.id}>
            {data.role === 'ADMIN' && <AdminDashboard data={data} />}
            {data.role === 'TEACHER' && <TeacherDashboard data={data} />}
            {data.role === 'STUDENT' && (
              <>
                <StudentProfile />
                <StudentDashboard data={data} />
              </>
            )}
            {data.role === 'STAFF' && <StaffDashboard data={data} />}
          </div>
        </>
      )}
    </>
  );
}
