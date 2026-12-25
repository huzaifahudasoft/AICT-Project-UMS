'use client';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/feedback';
import { allPages } from '../options';
import { useAccount } from '../shell';
import { attendanceColor } from './color';
import { own } from './types';

const colors = {
  green: 'bg-emerald-600',
  amber: 'bg-amber-500',
  red: 'bg-red-600',
  neutral: 'bg-slate-400',
} as const;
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
    <div className="space-y-6 wrap-anywhere">
      <h1 className="heading">Attendance</h1>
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
          {courses.map((course) => {
            const percentage = course.totalMeetings
              ? (course.present * 100) / course.totalMeetings
              : null;
            const color = attendanceColor(course.present, course.totalMeetings);
            const label = course.percentage ?? 'Not recorded';
            return (
              <details
                key={course.enrollmentId}
                className="panel group"
                aria-label={`${course.courseCode} attendance`}
              >
                <summary className="min-h-12 cursor-pointer list-none p-4 sm:p-6 [&::-webkit-details-marker]:hidden">
                  <span className="flex flex-wrap items-center justify-between gap-3">
                    <span className="font-semibold">{course.courseTitle}</span>
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      Attendance: {label}
                      <ChevronDown
                        size={18}
                        aria-hidden
                        className="transition-transform group-open:rotate-180"
                      />
                    </span>
                  </span>
                  <span
                    role="progressbar"
                    aria-label={`${course.courseTitle} attendance`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    {...(percentage === null
                      ? { 'aria-valuetext': 'Not recorded' }
                      : { 'aria-valuenow': percentage })}
                    className="mt-4 block h-1.5 overflow-hidden rounded-full bg-line"
                    data-color={color}
                  >
                    <span
                      className={`block h-full rounded-full ${colors[color]}`}
                      style={{ width: `${String(percentage ?? 0)}%` }}
                    />
                  </span>
                </summary>
                <div className="border-t border-line p-3 sm:p-6">
                  <p className="text-sm font-semibold text-action">Class</p>
                  <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                    {(
                      [
                        ['Course', course.courseTitle],
                        ['Course Code', course.courseCode],
                        ['Number of classes Conducted', course.totalMeetings],
                        ['Number of classes Attended', course.present],
                        [
                          'Academic Term',
                          info.terms.find((item) => item.id === course.termId)?.code ??
                            'Unavailable',
                        ],
                        ['Attendance Percentage', label],
                      ] as const
                    ).map(([name, value]) => (
                      <div key={name}>
                        <dt className="text-muted">{name}</dt>
                        <dd className="mt-1 font-medium">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  {course.history.length ? (
                    <div className="mt-6 overflow-x-auto">
                      <table
                        className="data-table w-full text-xs [&_th]:!px-1 [&_td]:!px-1 sm:text-sm sm:[&_th]:!px-4 sm:[&_td]:!px-4"
                        aria-label={`${course.courseCode} meeting history`}
                      >
                        <thead>
                          <tr>
                            <th scope="col">Sr. no</th>
                            <th scope="col">Date</th>
                            <th scope="col">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {course.history.map((row, index) => (
                            <tr key={row.meetingId}>
                              <td>{index + 1}</td>
                              <td>
                                <time dateTime={row.date}>{row.date}</time>
                              </td>
                              <td>{row.status === 'PRESENT' ? 'Present' : 'Absent'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="mt-5 text-sm text-muted">No recorded meetings yet.</p>
                  )}
                </div>
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}
