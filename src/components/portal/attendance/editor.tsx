'use client';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { ConfirmDialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/feedback';
import { Field } from '@/components/ui/form';
import { api, messageOf, RequestError, single } from '@/lib/auth/client';
import { useAccount } from '../shell';
import type { Meeting } from './types';

type Status = 'PRESENT' | 'ABSENT';
export function SheetEditor({
  meeting,
  close,
  saved,
  reload,
}: {
  meeting: Meeting;
  close: () => void;
  saved: () => void;
  reload: () => void;
}) {
  const { auth } = useAccount();
  const [values, setValues] = useState<Record<string, Status>>(() =>
    Object.fromEntries(meeting.entries.map((e) => [e.enrollmentId, e.status])),
  );
  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const correction = meeting.submittedAt !== null;
  const count = (value: Status) =>
    meeting.roster.filter((r) => values[r.enrollmentId] === value).length;
  const present = count('PRESENT');
  const absent = count('ABSENT');
  const unmarked = meeting.roster.length - present - absent;
  const { mutate, isPending, error } = useMutation({
    mutationFn: (key: string) =>
      api(
        `attendance/meetings/${meeting.id}/entries`,
        single(z.object({ id: z.string(), version: z.number(), submittedAt: z.string() })),
        {
          auth,
          method: 'PUT',
          idempotencyKey: key,
          body: {
            version: meeting.version,
            ...(correction && { reason: reason.trim() }),
            entries: meeting.roster.map((r) => ({
              enrollmentId: r.enrollmentId,
              status: values[r.enrollmentId],
            })),
          },
        },
      ),
    onSuccess: saved,
  });
  const stale = error instanceof RequestError && error.status === 412;
  return (
    <section className="panel p-4 sm:p-5" aria-label="Attendance sheet">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="subheading">{correction ? 'Correct saved sheet' : 'Record attendance'}</h2>
          <p className="mt-1 text-sm text-muted">
            {meeting.date} · Version {meeting.version}
            {correction && ' · Edit reason required'}
          </p>
        </div>
        <button type="button" className="secondary" onClick={close}>
          Close sheet
        </button>
      </div>
      <div className="my-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setValues(Object.fromEntries(meeting.roster.map((r) => [r.enrollmentId, 'PRESENT'])));
          }}
        >
          Mark all present
        </button>
        <p aria-live="polite" className="text-sm">
          Present: {present} · Absent: {absent} · Unmarked: {unmarked}
        </p>
      </div>
      {meeting.roster.length ? (
        <div className="overflow-x-auto">
          <table className="data-table min-w-[500px]" aria-label="Attendance entry grid">
            <thead>
              <tr>
                <th scope="col">Student</th>
                <th scope="col">Present</th>
                <th scope="col">Absent</th>
              </tr>
            </thead>
            <tbody>
              {meeting.roster.map((r) => (
                <tr key={r.enrollmentId}>
                  <th scope="row" className="sticky left-0 bg-surface text-left">
                    {r.fullName}
                    <span className="block text-xs font-normal text-muted">{r.rollOrEmpId}</span>
                  </th>
                  {(['PRESENT', 'ABSENT'] as const).map((status) => (
                    <td key={status}>
                      <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2">
                        <input
                          type="radio"
                          name={`attendance-${r.enrollmentId}`}
                          aria-label={`${status === 'PRESENT' ? 'Present' : 'Absent'} ${r.fullName}`}
                          checked={values[r.enrollmentId] === status}
                          onChange={() => {
                            setValues({ ...values, [r.enrollmentId]: status });
                          }}
                        />
                        {status === 'PRESENT' ? 'Present' : 'Absent'}
                      </label>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="No eligible students">
          Only active students enrolled by this meeting date can be marked.
        </EmptyState>
      )}
      {correction && (
        <div className="mt-4">
          <Field label="Edit Reason">
            <textarea
              className="control"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
              maxLength={2000}
              required
            />
          </Field>
        </div>
      )}
      <div className="mt-4">
        <button
          className="primary"
          type="button"
          disabled={!meeting.roster.length || unmarked > 0 || (correction && !reason.trim())}
          onClick={() => {
            setConfirmation(crypto.randomUUID());
          }}
        >
          Review and save
        </button>
      </div>
      {confirmation && (
        <ConfirmDialog
          title="Confirm attendance"
          busy={isPending}
          close={() => {
            setConfirmation(null);
          }}
          confirm={() => {
            mutate(confirmation);
          }}
        >
          <p className="text-sm">
            Save {present} present and {absent} absent for {meeting.date}?
          </p>
          {error && (
            <div role="alert" className="feedback mt-3">
              {stale
                ? 'This sheet changed. Reload the latest version before editing.'
                : messageOf(error)}
              {stale && (
                <button type="button" className="secondary mt-2" onClick={reload}>
                  Reload sheet
                </button>
              )}
            </div>
          )}
        </ConfirmDialog>
      )}
    </section>
  );
}
