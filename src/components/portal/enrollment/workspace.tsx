'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/feedback';
import { ownEnrollment } from '@/modules/enrollment/dto';
import { allPages } from '../options';
import { useAccount } from '../shell';

export function EnrollmentWorkspace() {
  const { user, auth, info } = useAccount();
  const currentSemester = user.semesterNo ?? 1;
  const [semester, setSemester] = useState(currentSemester);
  const query = useQuery({
    queryKey: ['enrollment', 'history', user.id],
    queryFn: ({ signal }) => allPages('my/enrollments', ownEnrollment, auth, signal),
    gcTime: 0,
  });
  const records = query.data?.filter((row) => row.status === 'ENROLLED') ?? [];
  const semesters = [
    ...new Set([
      currentSemester,
      ...records.flatMap((row) =>
        row.semesterNo && row.semesterNo <= currentSemester ? [row.semesterNo] : [],
      ),
    ]),
  ].sort((a, b) => a - b);
  const courses = records.filter((row) => row.semesterNo === semester);
  const activeTerm = info.terms.find((term) => term.status === 'ACTIVE');
  const credits = records
    .filter((row) => row.semesterNo === currentSemester && row.termId === activeTerm?.id)
    .reduce((total, row) => total + row.credits, 0);
  return (
    <div className="space-y-6 wrap-anywhere">
      <h1 className="heading">Enrollment</h1>
      <section
        className="panel flex flex-wrap items-center gap-x-8 gap-y-3 p-5 sm:p-6"
        aria-label="Student and term information"
      >
        <div>
          <p className="text-xs text-muted">Student</p>
          <p className="font-semibold">{user.fullName}</p>
        </div>
        <div>
          <p className="text-xs text-muted">Roll No</p>
          <p className="font-semibold">{user.rollOrEmpId}</p>
        </div>
        <div>
          <p className="text-xs text-muted">Program</p>
          <p className="font-semibold">{info.program ?? 'Not assigned'}</p>
        </div>
        <div>
          <p className="text-xs text-muted">Academic term</p>
          <p className="font-semibold">{activeTerm?.code ?? 'No active term'}</p>
        </div>
        <div>
          <p className="text-xs text-muted">Inprogress Credit</p>
          <p className="font-semibold">{credits}</p>
        </div>
      </section>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="subheading">Enrolled courses</h2>
        <label className="grid w-full gap-1 text-sm font-medium sm:w-auto">
          Semester
          <select
            className="control min-w-40"
            value={semester}
            onChange={(event) => {
              setSemester(Number(event.target.value));
            }}
          >
            {semesters.map((value) => (
              <option key={value} value={value}>
                Semester {value}
              </option>
            ))}
          </select>
        </label>
      </div>
      {query.error ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data ? (
        <LoadingSkeleton list />
      ) : !courses.length ? (
        <div className="panel">
          <EmptyState title="No enrolled courses">
            Your courses for this semester will appear here.
          </EmptyState>
        </div>
      ) : (
        <div className="grid gap-4">
          {courses.map((row) => (
            <article
              key={row.id}
              className="panel p-5 sm:p-6"
              aria-label={`${row.courseCode} enrollment`}
            >
              <h3 className="font-semibold">{row.courseTitle}</h3>
              <dl className="mt-4 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-muted">Course Code</dt>
                  <dd className="mt-1 font-medium">{row.courseCode}</dd>
                </div>
                <div>
                  <dt className="text-muted">Credit Hours</dt>
                  <dd className="mt-1 font-medium">{row.credits}</dd>
                </div>
                <div>
                  <dt className="text-muted">Teacher Name</dt>
                  <dd className="mt-1 font-medium">{row.teacherName}</dd>
                </div>
                <div>
                  <dt className="text-muted">Section</dt>
                  <dd className="mt-1 font-medium">{row.section}</dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
