'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { Field, Saved } from '@/components/ui/form';
import { api, messageOf, single } from '@/lib/auth/client';
import { directoryEntry } from '@/modules/users/dto';
import { section } from '../attendance/types';
import { allPages } from '../options';
import { useAccount } from '../shell';
import { grid, result, transcript, type Result } from './types';
import { TranscriptView } from './transcript';

export function ResultsWorkspace() {
  const { user } = useAccount();
  return (
    <div className="wrap-anywhere">
      <h1 className="heading print:hidden">Results</h1>
      <p className="mt-1 mb-5 text-sm text-muted print:hidden">
        Official publications and transcripts
      </p>
      {user.role === 'STUDENT' ? <Student /> : <StaffResults />}
    </div>
  );
}
function Student() {
  const { user, auth, info } = useAccount();
  const active = info.terms.find((term) => term.status === 'ACTIVE');
  const [semester, setSemester] = useState(active?.id ?? '');
  const query = useQuery({
    queryKey: ['results', 'transcript', user.id],
    queryFn: async ({ signal }) =>
      (await api(`results/transcript/${user.id}`, single(transcript), { auth, signal })).data,
    gcTime: 0,
  });
  if (query.error) return <ErrorState error={query.error} retry={() => void query.refetch()} />;
  if (!query.data) return <LoadingSkeleton list />;
  const result = query.data;
  const available = result.terms
    .filter((term) => term.results.length)
    .map((term) => ({ id: term.termId, code: term.termCode }));
  if (active && !available.some((term) => term.id === active.id))
    available.unshift({ id: active.id, code: active.code });
  const selected = semester || available[0]?.id || '';
  return (
    <>
      <label className="mb-5 grid w-full gap-1 text-sm font-medium sm:w-fit print:hidden">
        Semester
        <select
          className="control min-w-40"
          value={selected}
          onChange={(event) => {
            setSemester(event.target.value);
          }}
        >
          {!available.length && <option value="">No semester available</option>}
          {available.map((term) => (
            <option key={term.id} value={term.id}>
              {term.code}
            </option>
          ))}
        </select>
      </label>
      <div className="print:hidden">
        <TranscriptView
          data={{
            ...result,
            terms: result.terms.filter((term) => term.termId === selected && term.results.length),
          }}
        />
      </div>
      <div className="hidden print:block">
        <TranscriptView data={result} />
      </div>
    </>
  );
}

function Table({
  rows,
  admin,
  reopen,
}: {
  rows: Result[];
  admin: boolean;
  reopen: (row: Result) => void;
}) {
  if (!rows.length)
    return (
      <EmptyState title="No published results">
        Published results for this selection will appear here.
      </EmptyState>
    );
  return (
    <div className="overflow-x-auto">
      <table className="data-table min-w-[680px]" aria-label="Published results">
        <thead>
          <tr>
            <th scope="col">Student</th>
            <th scope="col">Course</th>
            <th scope="col">Term</th>
            <th scope="col">Score</th>
            <th scope="col">Grade</th>
            <th scope="col">Revision</th>
            {admin && <th scope="col">Action</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row" className="text-left">
                {r.fullName}
                <span className="block text-xs text-muted">{r.rollOrEmpId}</span>
              </th>
              <td>
                {r.courseCode} · {r.section}
              </td>
              <td>{r.termCode}</td>
              <td>{r.total}</td>
              <td>
                {r.letter} · {r.points}
              </td>
              <td>{r.publicationNo}</td>
              {admin && (
                <td>
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => {
                      reopen(r);
                    }}
                  >
                    Reopen
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function StaffResults() {
  const { user, auth, info, termId } = useAccount();
  const cache = useQueryClient();
  const admin = user.role === 'ADMIN';
  const term =
    info.terms.find((t) => t.id === termId) ?? info.terms.find((t) => t.status === 'ACTIVE');
  const [selected, setSelected] = useState('');
  const [studentId, setStudentId] = useState('');
  const [target, setTarget] = useState<Result | null>(null);
  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const sections = useQuery({
    queryKey: ['results', 'sections', user.id],
    queryFn: ({ signal }) => allPages('attendance/sections', section, auth, signal),
    gcTime: 0,
  });
  const choices = sections.data?.filter((s) => !term || s.termId === term.id) ?? [];
  const current = choices.find((s) => s.id === selected) ?? choices[0];
  const offeringId = current?.id ?? '';
  const results = useQuery({
    queryKey: ['results', 'list', user.id, offeringId, admin ? studentId : ''],
    queryFn: ({ signal }) =>
      allPages(
        `results?offeringId=${offeringId}${admin && studentId ? `&studentId=${studentId}` : ''}`,
        result,
        auth,
        signal,
      ),
    enabled: !!offeringId,
    gcTime: 0,
  });
  const marks = useQuery({
    queryKey: ['results', 'readiness', user.id, offeringId],
    queryFn: ({ signal }) => api(`offerings/${offeringId}/marks`, single(grid), { auth, signal }),
    enabled: !!offeringId && !admin,
    gcTime: 0,
  });
  const users = useQuery({
    queryKey: ['results', 'students', user.id],
    queryFn: ({ signal }) => allPages('users?role=STUDENT', directoryEntry, auth, signal),
    enabled: admin,
    gcTime: 0,
  });
  const transcriptQuery = useQuery({
    queryKey: ['results', 'transcript', studentId],
    queryFn: ({ signal }) =>
      api(`results/transcript/${studentId}`, single(transcript), { auth, signal }),
    enabled: admin && !!studentId,
    gcTime: 0,
  });
  const plan = marks.data?.data.plan;
  function refresh() {
    for (const key of ['results', 'assessments', 'dashboard'])
      void cache.invalidateQueries({ queryKey: [key] });
  }
  const publishing = useMutation({
    mutationFn: (key: string) =>
      api(
        `offerings/${offeringId}/results/publish`,
        single(
          z.object({
            id: z.string(),
            publicationNo: z.number(),
            count: z.number(),
            version: z.number(),
          }),
        ),
        { auth, method: 'POST', idempotencyKey: key, body: { version: plan?.version } },
      ),
    onSuccess: () => {
      setConfirmation(null);
      setNotice('Results published.');
      refresh();
    },
  });
  const reopening = useMutation({
    mutationFn: () =>
      api(
        `results/${target?.id ?? ''}/reopen`,
        single(z.object({ id: z.string(), version: z.number() })),
        { auth, method: 'POST', body: { reason } },
      ),
    onSuccess: () => {
      setTarget(null);
      setReason('');
      setNotice('Publication reopened; the previous result remains official until republished.');
      refresh();
    },
  });
  const error =
    sections.error ?? results.error ?? marks.error ?? users.error ?? transcriptQuery.error;
  const ready =
    sections.data &&
    (!offeringId || (results.data && (admin || marks.data))) &&
    (!admin || users.data);
  return (
    <div className="grid gap-4">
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
            if (offeringId) {
              void results.refetch();
              if (!admin) void marks.refetch();
            }
            if (admin) {
              void users.refetch();
              if (studentId) void transcriptQuery.refetch();
            }
          }}
        />
      ) : !ready ? (
        <LoadingSkeleton list />
      ) : (
        <>
          <section className="panel grid gap-4 p-4 sm:grid-cols-2">
            <Field label="Section">
              <select
                className="control"
                value={offeringId}
                onChange={(e) => {
                  setSelected(e.target.value);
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
            {admin && (
              <Field label="Student">
                <select
                  className="control"
                  value={studentId}
                  onChange={(e) => {
                    setStudentId(e.target.value);
                  }}
                >
                  <option value="">All students</option>
                  {users.data?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.rollOrEmpId} · {s.fullName}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </section>
          {!admin && offeringId && (
            <section className="panel p-4">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="subheading">Publication readiness</h2>
                <StatusBadge tone={marks.data?.data.completeRoster ? 'good' : 'danger'}>
                  {marks.data?.data.completeRoster ? 'Complete roster' : 'Incomplete marks'}
                </StatusBadge>
                <span className="text-sm text-muted">
                  Publication {plan?.publicationNo ?? 0} · {plan?.status ?? 'No plan'}
                </span>
              </div>
              {plan?.reopenReason && (
                <p className="feedback mt-3" role="status">
                  Reopened: {plan.reopenReason}
                </p>
              )}
              <button
                className="primary mt-4"
                type="button"
                disabled={
                  !plan ||
                  plan.status === 'PUBLISHED' ||
                  !marks.data?.data.completeRoster ||
                  term?.status === 'CLOSED'
                }
                onClick={() => {
                  setConfirmation(crypto.randomUUID());
                }}
              >
                Publish results
              </button>
            </section>
          )}
          <section className="panel p-4">
            <h2 className="subheading mb-3">Published section results</h2>
            <Table
              rows={results.data ?? []}
              admin={admin && term?.status !== 'CLOSED'}
              reopen={(row) => {
                setTarget(row);
              }}
            />
          </section>
          {admin &&
            studentId &&
            (transcriptQuery.data ? (
              <TranscriptView data={transcriptQuery.data.data} />
            ) : (
              <LoadingSkeleton list />
            ))}
        </>
      )}
      {confirmation && (
        <ConfirmDialog
          title="Publish results"
          busy={publishing.isPending}
          close={() => {
            setConfirmation(null);
          }}
          confirm={() => {
            publishing.mutate(confirmation);
          }}
        >
          <p className="text-sm">
            Publish a new official result for every active student in this section?
          </p>
          {publishing.error && (
            <p role="alert" className="feedback mt-3">
              {messageOf(publishing.error)}
            </p>
          )}
        </ConfirmDialog>
      )}
      {target && (
        <Dialog
          title="Reopen publication"
          busy={reopening.isPending}
          close={() => {
            setTarget(null);
          }}
        >
          <p className="mb-3 text-sm text-muted">
            Existing results remain visible until the Teacher republishes.
          </p>
          <Field label="Reason">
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
          {reopening.error && (
            <p role="alert" className="feedback mt-3">
              {messageOf(reopening.error)}
            </p>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setTarget(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              disabled={!reason.trim() || reopening.isPending}
              onClick={() => {
                reopening.mutate();
              }}
            >
              Reopen publication
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
