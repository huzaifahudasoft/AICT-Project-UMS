'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/feedback';
import { timetableEntry } from '@/modules/calendar/dto';
import { section } from '../attendance/types';
import { clock, weekdays } from '../calendar/slot';
import { allPages } from '../options';
import { useAccount } from '../shell';

export function BatchSelector({ area }: { area: 'attendance' | 'assessments' | 'results' }) {
  const { auth, user, info, termId } = useAccount();
  const term =
    info.terms.find((t) => t.id === termId) ?? info.terms.find((t) => t.status === 'ACTIVE');
  const [course, setCourse] = useState('');
  const sections = useQuery({
    queryKey: ['teacher-batches', user.id],
    queryFn: ({ signal }) => allPages('attendance/sections', section, auth, signal),
    gcTime: 0,
  });
  const slots = useQuery({
    queryKey: ['teacher-batch-calendar', user.id, term?.id],
    queryFn: ({ signal }) =>
      allPages(`calendar?termId=${term?.id ?? ''}&include=labels`, timetableEntry, auth, signal),
    enabled: !!term,
    gcTime: 0,
  });
  const choices = sections.data?.filter((item) => item.termId === term?.id) ?? [];
  const courses = [
    ...new Map(choices.map((item) => [item.courseCode, item.courseTitle])).entries(),
  ];
  const selected = courses.some(([code]) => code === course) ? course : (courses[0]?.[0] ?? '');
  const error = sections.error ?? slots.error;
  return (
    <div className="space-y-6 wrap-anywhere">
      <div>
        <h1 className="heading">
          {area[0]?.toUpperCase()}
          {area.slice(1)}
        </h1>
        <p className="mt-1 text-sm text-muted">Choose a course and batch to continue.</p>
      </div>
      {error ? (
        <ErrorState
          error={error}
          retry={() => {
            void sections.refetch();
            if (term) void slots.refetch();
          }}
        />
      ) : !sections.data || (term && !slots.data) ? (
        <LoadingSkeleton list />
      ) : !choices.length ? (
        <div className="panel">
          <EmptyState title="No assigned sections">Choose a term with assigned courses.</EmptyState>
        </div>
      ) : (
        <>
          <label className="grid w-full max-w-md gap-2 text-sm font-medium">
            Course
            <select
              className="control"
              value={selected}
              onChange={(event) => {
                setCourse(event.target.value);
              }}
            >
              {courses.map(([code, title]) => (
                <option key={code} value={code}>
                  {code} · {title}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {choices
              .filter((item) => item.courseCode === selected)
              .map((item) => {
                const schedule =
                  slots.data?.filter(
                    (slot) =>
                      slot.offeringId === item.id &&
                      slot.kind === 'CLASS' &&
                      slot.status === 'PUBLISHED',
                  ) ?? [];
                return (
                  <Link
                    key={item.id}
                    href={`/teacher/${area}/${item.id}?termId=${item.termId}`}
                    className="panel block space-y-3 p-6 transition hover:border-action focus-visible:outline-2 focus-visible:outline-action"
                  >
                    <h2 className="subheading">Section {item.section}</h2>
                    <p className="text-sm text-muted">{item.courseTitle}</p>
                    {schedule.length ? (
                      schedule.map(
                        (slot) =>
                          slot.kind === 'CLASS' && (
                            <p key={slot.id} className="text-sm">
                              {weekdays[slot.weekday - 1]} · {clock(slot.startMin)}–
                              {clock(slot.endMin)}
                              <span className="block text-muted">Room {slot.roomCode}</span>
                            </p>
                          ),
                      )
                    ) : (
                      <p className="text-sm text-muted">Schedule not available</p>
                    )}
                  </Link>
                );
              })}
          </div>
        </>
      )}
    </div>
  );
}
