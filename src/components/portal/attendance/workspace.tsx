'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import Link from 'next/link';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { Field, Saved } from '@/components/ui/form';
import { api, messageOf, single } from '@/lib/auth/client';
import { calculateAttendancePercentage } from '@/lib/decimal';
import { utcToCampus } from '@/lib/time';
import { useTimeZone } from '@/lib/time/context';
import { timetableEntry } from '@/modules/calendar/dto';
import { clock } from '../calendar/slot';
import { allPages } from '../options';
import { useAccount } from '../shell';
import { SheetEditor } from './editor';
import { StudentAttendance } from './student';
import { createdMeeting, meeting, report, section, type Meeting, type Report } from './types';

export function AttendanceWorkspace({ today, offeringId }: { today: string; offeringId?: string }) {
  const { user, termId } = useAccount();
  const timeZone = useTimeZone();
  return user.role === 'STUDENT' ? (
    <StudentAttendance />
  ) : (
    <StaffWorkspace
      key={`${termId}-${offeringId ?? ''}`}
      today={utcToCampus(today, timeZone).date}
      focusedId={offeringId}
    />
  );
}
function StaffWorkspace({ today, focusedId }: { today: string; focusedId?: string | undefined }) {
  const { auth, user, info, termId } = useAccount();
  const cache = useQueryClient();
  const term =
    info.terms.find((t) => t.id === termId) ?? info.terms.find((t) => t.status === 'ACTIVE');
  const [selection, setSelection] = useState('');
  const [slotId, setSlotId] = useState('');
  const [date, setDate] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [editor, setEditor] = useState<Meeting | null>(null);
  const [notice, setNotice] = useState('');
  const teacher = user.role === 'TEACHER';
  const sections = useQuery({
    queryKey: ['attendance', 'sections', user.id],
    queryFn: ({ signal }) => allPages('attendance/sections', section, auth, signal),
    gcTime: 0,
  });
  const choices = sections.data?.filter((s) => (term ? s.termId === term.id : !focusedId)) ?? [];
  const selected = focusedId
    ? choices.find((s) => s.id === focusedId)
    : (choices.find((s) => s.id === selection) ?? choices[0]);
  const offeringId = selected?.id ?? '';
  const meetings = useQuery({
    queryKey: ['attendance', 'meetings', user.id, offeringId],
    queryFn: ({ signal }) =>
      allPages(`attendance/meetings?offeringId=${offeringId}`, meeting, auth, signal),
    enabled: !!offeringId,
    gcTime: 0,
  });
  const reports = useQuery({
    queryKey: ['attendance', 'report', user.id, offeringId],
    queryFn: ({ signal }) =>
      allPages(`attendance/sections/${offeringId}/report`, report, auth, signal),
    enabled: !!offeringId,
    gcTime: 0,
  });
  const slots = useQuery({
    queryKey: ['attendance', 'slots', user.id, offeringId],
    queryFn: ({ signal }) =>
      allPages(`calendar?offeringId=${offeringId}&include=labels`, timetableEntry, auth, signal),
    enabled: !!offeringId && teacher,
    gcTime: 0,
  });
  const classes = slots.data?.filter((s) => s.kind === 'CLASS' && s.status === 'PUBLISHED') ?? [];
  const chosenSlot = classes.find((s) => s.id === slotId) ?? classes[0];
  const missing = classes
    .flatMap((s) =>
      s.occurrences
        .filter(
          (day) => day <= today && !meetings.data?.some((m) => m.slotId === s.id && m.date === day),
        )
        .map((day) => ({ slot: s, date: day })),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  const create = useMutation({
    mutationFn: () =>
      api('attendance/meetings', single(createdMeeting), {
        auth,
        method: 'POST',
        idempotencyKey: crypto.randomUUID(),
        body: { offeringId, slotId: chosenSlot?.id, date },
      }),
    onSuccess: ({ data }) => {
      setEditor({ ...data, submittedAt: null, reason: null, entries: [] });
      void meetings.refetch();
    },
  });
  function refresh() {
    for (const key of ['attendance', 'dashboard'])
      void cache.invalidateQueries({ queryKey: [key] });
  }
  const error = sections.error ?? meetings.error ?? reports.error ?? (teacher ? slots.error : null);
  const ready =
    sections.data && (!offeringId || (meetings.data && reports.data && (!teacher || slots.data)));
  const rangeError = !!from && !!to && from > to;
  const filteredMeetings =
    meetings.data?.filter((m) => (!from || m.date >= from) && (!to || m.date <= to)) ?? [];
  function ranged(row: Report) {
    if (!from && !to) return row;
    const entries = filteredMeetings
      .filter((m) => m.submittedAt && m.roster.some((r) => r.enrollmentId === row.enrollmentId))
      .flatMap((m) => m.entries.filter((e) => e.enrollmentId === row.enrollmentId));
    const present = entries.filter((e) => e.status === 'PRESENT').length;
    const value = calculateAttendancePercentage(present, entries.length, row.threshold);
    return {
      ...row,
      present,
      absent: entries.length - present,
      totalMeetings: entries.length,
      percentage: value.percentage === null ? null : value.display,
      isShortAttendance: value.belowThreshold,
    };
  }
  return (
    <div className="wrap-anywhere">
      <h1 className="heading">Attendance</h1>
      <p className="mt-1 mb-5 text-sm text-muted">
        {teacher ? 'Record and correct assigned class sheets' : 'Read-only attendance reports'}
      </p>
      <Saved
        message={notice}
        dismiss={() => {
          setNotice('');
        }}
      />
      {error ? (
        <ErrorState
          error={error}
          retry={() => {
            void sections.refetch();
            void meetings.refetch();
            void reports.refetch();
            if (teacher) void slots.refetch();
          }}
        />
      ) : !ready ? (
        <LoadingSkeleton list />
      ) : !choices.length || (focusedId && !selected) ? (
        <div className="panel">
          <EmptyState title="No sections">Choose a term with available sections.</EmptyState>
        </div>
      ) : (
        <div className="grid gap-4">
          <section className="panel p-4 sm:p-5">
            {focusedId ? (
              <>
                <Link
                  className="text-link"
                  href={`/teacher/attendance${term ? `?termId=${term.id}` : ''}`}
                >
                  ← Back to batches
                </Link>
                <h2 className="subheading mt-3">
                  {selected?.courseTitle} · Section {selected?.section}
                </h2>
                {term?.status === 'CLOSED' && <p className="text-muted">Closed term — read only</p>}
              </>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Section">
                  <select
                    className="control"
                    value={offeringId}
                    onChange={(e) => {
                      setSelection(e.target.value);
                      setSlotId('');
                      setDate('');
                      setEditor(null);
                    }}
                  >
                    <option value="" disabled>
                      Select a section
                    </option>
                    {choices.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.courseCode} · {s.courseTitle} · {s.section}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="self-end text-sm text-muted">
                  {term?.code} {term?.status === 'CLOSED' && '· Closed term — read only'}
                </div>
              </div>
            )}
          </section>
          {teacher && term?.status !== 'CLOSED' && (
            <section className="panel p-4 sm:p-5">
              <h2 className="subheading">Start meeting</h2>
              <p className="mt-1 text-sm text-muted">
                Choose a published class and a scheduled date, no later than today.
              </p>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <Field label="Class slot">
                  <select
                    className="control"
                    value={chosenSlot?.id ?? ''}
                    onChange={(e) => {
                      setSlotId(e.target.value);
                    }}
                  >
                    <option value="" disabled>
                      Select a class
                    </option>
                    {classes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.courseCode} · {clock(s.startMin)}–{clock(s.endMin)} · {s.roomCode}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Meeting date">
                  <input
                    className="control"
                    type="date"
                    max={today}
                    value={date}
                    onChange={(e) => {
                      setDate(e.target.value);
                    }}
                  />
                </Field>
              </div>
              <button
                className="primary mt-4"
                type="button"
                disabled={
                  !chosenSlot ||
                  !date ||
                  !chosenSlot.occurrences.includes(date) ||
                  date > today ||
                  create.isPending
                }
                onClick={() => {
                  create.mutate();
                }}
              >
                Start meeting
              </button>
              {create.error && (
                <p className="feedback mt-3" role="alert">
                  {messageOf(create.error)}
                </p>
              )}
              <h3 className="mt-5 font-semibold">Missing scheduled sheets</h3>
              {missing.length ? (
                <ul className="mt-2 max-h-48 divide-y divide-line overflow-auto">
                  {missing.map((item) => (
                    <li
                      key={`${item.slot.id}-${item.date}`}
                      className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm"
                    >
                      <span>
                        {item.date} · {clock(item.slot.startMin)}–{clock(item.slot.endMin)}
                      </span>
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => {
                          setSlotId(item.slot.id);
                          setDate(item.date);
                        }}
                      >
                        Select date
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-muted">No missing scheduled sheets.</p>
              )}
            </section>
          )}
          {editor && teacher && (
            <SheetEditor
              key={`${editor.id}-${String(editor.version)}`}
              meeting={editor}
              close={() => {
                setEditor(null);
              }}
              reload={() => {
                setEditor(null);
                refresh();
                setNotice('Sheet reloaded. Open the latest version from meeting history.');
              }}
              saved={() => {
                setEditor(null);
                setNotice('Attendance sheet saved.');
                refresh();
              }}
            />
          )}
          {!teacher && (
            <section className="panel p-4 sm:p-5">
              <h2 className="subheading">Date range</h2>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <Field label="From">
                  <input
                    type="date"
                    className="control"
                    value={from}
                    onChange={(e) => {
                      setFrom(e.target.value);
                    }}
                  />
                </Field>
                <Field label="To">
                  <input
                    type="date"
                    className="control"
                    value={to}
                    onChange={(e) => {
                      setTo(e.target.value);
                    }}
                  />
                </Field>
              </div>
              {rangeError && (
                <p className="feedback mt-3" role="alert">
                  The end date must not precede the start date.
                </p>
              )}
            </section>
          )}
          {!rangeError && (
            <section className="panel p-4 sm:p-5">
              <h2 className="subheading">{teacher ? 'At-risk students' : 'Section report'}</h2>
              {(() => {
                const rows = (reports.data ?? [])
                  .map(ranged)
                  .filter((r) => !teacher || r.isShortAttendance);
                return rows.length ? (
                  <div className="mt-3 overflow-x-auto">
                    <table
                      className="data-table min-w-[500px]"
                      aria-label={teacher ? 'At-risk students' : 'Attendance report'}
                    >
                      <thead>
                        <tr>
                          <th scope="col">Student</th>
                          <th scope="col">Present / meetings</th>
                          <th scope="col">Attendance</th>
                          <th scope="col">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr key={r.enrollmentId}>
                            <th scope="row" className="text-left">
                              {r.fullName}
                              <span className="block text-xs text-muted">{r.rollOrEmpId}</span>
                            </th>
                            <td>
                              {r.present} / {r.totalMeetings}
                            </td>
                            <td>{r.percentage ?? 'Not recorded'}</td>
                            <td>
                              {r.totalMeetings > 0 && (
                                <StatusBadge tone={r.isShortAttendance ? 'danger' : 'good'}>
                                  {r.isShortAttendance ? 'Short attendance' : 'Normal'}
                                </StatusBadge>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-muted">
                    {teacher ? 'No students below the threshold.' : 'No enrolled students.'}
                  </p>
                );
              })()}
            </section>
          )}
          <section className="panel p-4 sm:p-5">
            <h2 className="subheading">Meeting history</h2>
            {filteredMeetings.length ? (
              <ul className="mt-3 divide-y divide-line">
                {filteredMeetings.map((m) => (
                  <li
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                  >
                    <div>
                      <strong>{m.date}</strong> · Version {m.version}
                      <span className="block text-muted">
                        {m.submittedAt
                          ? `${String(m.entries.filter((e) => e.status === 'PRESENT').length)} present · ${String(m.entries.filter((e) => e.status === 'ABSENT').length)} absent`
                          : 'Not submitted'}
                      </span>
                    </div>
                    {teacher && term?.status !== 'CLOSED' && (
                      <button
                        className="secondary"
                        type="button"
                        onClick={() => {
                          setEditor(m);
                        }}
                      >
                        {' '}
                        {m.submittedAt ? 'Correct sheet' : 'Open sheet'}{' '}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted">No meetings in this range.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
