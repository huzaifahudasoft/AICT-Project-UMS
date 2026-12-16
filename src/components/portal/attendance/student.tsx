'use client';
import { useQuery } from '@tanstack/react-query';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { allPages } from '../options';
import { useAccount } from '../shell';
import { clock } from '../calendar/slot';
import { own } from './types';

export function StudentAttendance() {
  const { auth, user, termId, info } = useAccount();
  const term =
    info.terms.find((t) => t.id === termId) ?? info.terms.find((t) => t.status === 'ACTIVE');
  const query = useQuery({
    queryKey: ['attendance', 'my', user.id],
    queryFn: ({ signal }) => allPages('attendance/my', own, auth, signal),
    gcTime: 0,
  });
  const courses = query.data?.filter((c) => !term || c.termId === term.id) ?? [];
  return (
    <div className="wrap-anywhere">
      <h1 className="heading">Attendance</h1>
      <p className="mt-1 mb-5 text-sm text-muted">
        Your recorded course attendance and meeting evidence · Asia/Karachi
      </p>
      {query.error ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data ? (
        <LoadingSkeleton list />
      ) : !courses.length ? (
        <div className="panel">
          <EmptyState title="No course attendance">
            Your enrolled courses will appear here.
          </EmptyState>
        </div>
      ) : (
        <div className="grid gap-4">
          {courses.map((course) => (
            <section
              key={course.enrollmentId}
              className="panel p-4 sm:p-5"
              aria-label={`${course.courseCode} attendance`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="subheading">
                    {course.courseCode} · {course.courseTitle}
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    Section {course.section} · {course.present} of {course.totalMeetings} present
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-xl">{course.percentage ?? 'Not recorded'}</strong>
                  {course.totalMeetings > 0 && (
                    <StatusBadge tone={course.isShortAttendance ? 'danger' : 'good'}>
                      {course.isShortAttendance ? 'Short attendance' : 'Normal'}
                    </StatusBadge>
                  )}
                </div>
              </div>
              {course.history.length ? (
                <div className="mt-4 overflow-x-auto">
                  <table
                    className="data-table min-w-[360px]"
                    aria-label={`${course.courseCode} meeting history`}
                  >
                    <thead>
                      <tr>
                        <th scope="col">Date</th>
                        <th scope="col">Time</th>
                        <th scope="col">Status</th>
                        <th scope="col">Changes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {course.history.map((row) => (
                        <tr key={row.meetingId}>
                          <td>
                            <time dateTime={row.date}>{row.date}</time>
                          </td>
                          <td>
                            {row.startMin !== null && row.endMin !== null
                              ? `${clock(row.startMin)}–${clock(row.endMin)}`
                              : 'Time unavailable'}
                          </td>
                          <td>
                            <StatusBadge tone={row.status === 'PRESENT' ? 'good' : 'danger'}>
                              {row.status === 'PRESENT' ? 'Present' : 'Absent'}
                            </StatusBadge>
                          </td>
                          <td>{row.corrected ? 'Corrected' : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-4 text-sm text-muted">No recorded meetings yet.</p>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
