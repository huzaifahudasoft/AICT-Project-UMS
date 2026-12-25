'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type SyntheticEvent } from 'react';
import { z } from 'zod';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { Field, FormActions, Saved } from '@/components/ui/form';
import { api, messageOf, single, RequestError } from '@/lib/auth/client';
import { allPages } from '../options';
import { useAccount } from '../shell';
import { useTimeZone } from '@/lib/time/context';
import { caseRow } from './types';
type Choice = { id: string; name: string };
type Assignee = Choice & { departmentId: string };
const states = ['PENDING', 'REVIEW', 'FORWARDED', 'NEEDS_INFO', 'APPROVED', 'REJECTED'];
const types = ['WITHDRAWAL', 'INFO_CORRECTION', 'GENERAL', 'COMPLAINT'];
const date = (value: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value));
export function CasesWorkspace({
  id,
  assignees,
  departments,
}: {
  id?: string | undefined;
  assignees: Assignee[];
  departments: Choice[];
}) {
  const { user, auth } = useAccount();
  const timeZone = useTimeZone();
  const cache = useQueryClient();
  const student = user.role === 'STUDENT';
  const admin = user.role === 'ADMIN';
  const root = `/${user.role.toLowerCase()}/cases`;
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [department, setDepartment] = useState('');
  const [assignee, setAssignee] = useState('');
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<'create' | 'approve' | 'reject' | null>(null);
  const [subject, setSubject] = useState('');
  const [details, setDetails] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [text, setText] = useState('');
  const [visibility, setVisibility] = useState<'PUBLIC' | 'INTERNAL'>('INTERNAL');
  const [stage, setStage] = useState('');
  const [assigned, setAssigned] = useState('');
  const [decisionNote, setDecisionNote] = useState('');
  const [key, setKey] = useState('');
  const [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: ['cases', user.id, id ?? 'list'],
    queryFn: async ({ signal }) =>
      id
        ? (await api(`cases/${id}`, single(caseRow), { auth, signal })).data
        : allPages('cases', caseRow, auth, signal),
    gcTime: 0,
  });
  const row = query.data && !Array.isArray(query.data) ? query.data : null;
  const action = useMutation({
    mutationFn: async ({ kind }: { kind: 'create' | 'note' | 'triage' | 'approve' | 'reject' }) => {
      let path = 'cases';
      let body: object = {};
      let method: 'POST' | 'PATCH' = 'POST';
      if (kind === 'create')
        body = {
          type: 'INFO_CORRECTION',
          subject,
          details,
          changes: {
            ...(name.trim() && { fullName: name }),
            ...(phone.trim() && { phone }),
            ...(address.trim() && { address }),
          },
        };
      if (kind === 'note') {
        path = `cases/${id ?? ''}/events`;
        body = { text, visibility: student ? 'PUBLIC' : visibility };
      }
      if (kind === 'triage') {
        path = `cases/${id ?? ''}/triage`;
        method = 'PATCH';
        body = {
          status: stage || row?.status,
          assigneeId: assigned === '-' ? null : assigned || row?.assigneeId || null,
          visibility,
        };
      }
      if (kind === 'approve' || kind === 'reject') {
        path = `cases/${id ?? ''}/decide`;
        body = {
          decision: kind === 'approve' ? 'APPROVE' : 'REJECT',
          note: decisionNote,
          version: row?.version,
        };
      }
      return api(path, z.unknown(), {
        auth,
        method,
        body,
        ...(['triage', 'approve', 'reject'].includes(kind) && row && { version: row.version }),
        ...(['approve', 'reject'].includes(kind) && { idempotencyKey: key }),
      });
    },
    onSuccess: () => {
      setModal(null);
      setText('');
      setDecisionNote('');
      setNotice('Case updated.');
      void cache.invalidateQueries({ queryKey: ['cases'] });
    },
  });
  const error = action.error ? messageOf(action.error) : undefined;
  const stale = action.error instanceof RequestError && action.error.status === 412;
  const submit = (kind: 'create' | 'note' | 'triage') => (e: SyntheticEvent) => {
    e.preventDefault();
    action.mutate({ kind });
  };
  const list = Array.isArray(query.data)
    ? query.data.filter(
        (r) =>
          (!status || r.status === status) &&
          (!type || r.type === type) &&
          (!department || r.departmentId === department) &&
          (!assignee || r.assigneeId === assignee) &&
          (!search ||
            `${r.caseNo} ${r.subject} ${r.details}`.toLowerCase().includes(search.toLowerCase())),
      )
    : [];
  const terminal = row?.status === 'APPROVED' || row?.status === 'REJECTED';
  return (
    <div className="grid min-w-0 gap-4 wrap-anywhere">
      <Saved
        message={notice}
        dismiss={() => {
          setNotice('');
        }}
      />
      <h1 className="heading">Service cases</h1>
      {query.error ? (
        <ErrorState
          error={query.error}
          retry={() => {
            void query.refetch();
          }}
        />
      ) : !query.data ? (
        <LoadingSkeleton list />
      ) : row ? (
        <>
          <Link className="text-link" href={root}>
            Back to cases
          </Link>
          <section className="panel grid gap-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="subheading">
                {row.caseNo} · {row.subject}
              </h2>
              <StatusBadge>{row.status}</StatusBadge>
            </div>
            <p>{row.details}</p>
            <p className="text-sm text-muted">
              {row.type} · Created {date(row.createdAt, timeZone)} · Updated{' '}
              {date(row.updatedAt, timeZone)}
            </p>
            {row.enrollmentId && <p>Withdrawal enrollment: {row.enrollmentId}</p>}
            {row.changes && (
              <div>
                <h3 className="font-semibold">Requested changes</h3>
                {Object.entries(row.changes).map(([field, value]) => (
                  <p key={field}>
                    {field}: {value}
                  </p>
                ))}
              </div>
            )}
          </section>
          <section className="panel grid gap-3 p-4">
            <h2 className="subheading">Timeline</h2>
            {row.events?.map((e) => (
              <article className="rounded border border-line p-3" key={e.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={e.visibility === 'INTERNAL' ? 'danger' : 'good'}>
                    {e.visibility}
                  </StatusBadge>
                  <span className="text-xs text-muted">
                    {e.stage} · {date(e.createdAt, timeZone)}
                  </span>
                </div>
                <p className="mt-2 whitespace-pre-wrap">{e.text}</p>
              </article>
            ))}
          </section>
          {!terminal && (!student || row.status === 'NEEDS_INFO') && (
            <form onSubmit={submit('note')} className="panel grid gap-3 p-4">
              <h2 className="subheading">{student ? 'Reply to case' : 'Add Note'}</h2>
              {!student && (
                <Field label="Note visibility">
                  <select
                    className="control"
                    value={visibility}
                    onChange={(e) => {
                      setVisibility(e.target.value === 'PUBLIC' ? 'PUBLIC' : 'INTERNAL');
                    }}
                  >
                    <option>INTERNAL</option>
                    <option>PUBLIC</option>
                  </select>
                </Field>
              )}
              {!student && visibility === 'PUBLIC' && (
                <p className="feedback">Public notes are visible to the student.</p>
              )}
              <Field label="Note">
                <textarea
                  required
                  maxLength={2000}
                  className="control"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                  }}
                />
              </Field>
              <button className="primary" type="submit" disabled={action.isPending}>
                Add Note
              </button>
            </form>
          )}
          {!student && !terminal && (
            <form onSubmit={submit('triage')} className="panel grid gap-3 p-4">
              <h2 className="subheading">Triage &amp; Assign</h2>
              <Field label="Stage">
                <select
                  className="control"
                  value={stage || row.status}
                  onChange={(e) => {
                    setStage(e.target.value);
                  }}
                >
                  {states.slice(0, 4).map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field label="Assignee">
                <select
                  className="control"
                  value={assigned || row.assigneeId || ''}
                  onChange={(e) => {
                    setAssigned(e.target.value || '-');
                  }}
                >
                  <option value="-">Unassigned</option>
                  {assignees
                    .filter((a) => a.departmentId === row.departmentId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </Field>
              <button className="secondary" type="submit" disabled={action.isPending}>
                Save triage
              </button>
            </form>
          )}
          {admin && !terminal && (
            <section className="panel grid gap-3 p-4">
              <h2 className="subheading">Final Decision</h2>
              <Field label="Decision note">
                <textarea
                  className="control"
                  value={decisionNote}
                  onChange={(e) => {
                    setDecisionNote(e.target.value);
                  }}
                />
              </Field>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    setKey(crypto.randomUUID());
                    setModal('approve');
                  }}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="danger-button"
                  disabled={!decisionNote.trim()}
                  onClick={() => {
                    setKey(crypto.randomUUID());
                    setModal('reject');
                  }}
                >
                  Reject
                </button>
              </div>
            </section>
          )}
          {error && (
            <div className="feedback" role="alert">
              {error}
              {stale && (
                <button
                  type="button"
                  className="secondary ml-2"
                  onClick={() => {
                    void query.refetch();
                    action.reset();
                    setStage('');
                    setAssigned('');
                  }}
                >
                  Reload current case
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {student && (
              <>
                <button
                  className="primary"
                  type="button"
                  onClick={() => {
                    action.reset();
                    setModal('create');
                  }}
                >
                  New Info Correction
                </button>
                <Link className="secondary" href="/student/enrollment">
                  Request a withdrawal
                </Link>
              </>
            )}
          </div>
          {!student && (
            <section className="panel grid gap-3 p-4 sm:grid-cols-2">
              <Field label="Search">
                <input
                  className="control"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                  }}
                />
              </Field>
              <Field label="Status filter">
                <select
                  className="control"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                  }}
                >
                  <option value="">All statuses</option>
                  {states.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field label="Type filter">
                <select
                  className="control"
                  value={type}
                  onChange={(e) => {
                    setType(e.target.value);
                  }}
                >
                  <option value="">All types</option>
                  {types.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field label="Assignee filter">
                <select
                  className="control"
                  value={assignee}
                  onChange={(e) => {
                    setAssignee(e.target.value);
                  }}
                >
                  <option value="">All assignees</option>
                  {assignees.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
              {admin && (
                <Field label="Department filter">
                  <select
                    className="control"
                    value={department}
                    onChange={(e) => {
                      setDepartment(e.target.value);
                    }}
                  >
                    <option value="">All departments</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </section>
          )}
          <section className="panel p-4">
            {!list.length ? (
              <EmptyState title="No cases">Cases will appear here.</EmptyState>
            ) : (
              <ul className="grid gap-3">
                {list.map((r) => (
                  <li key={r.id} className="rounded border border-line p-3">
                    <div className="flex flex-wrap justify-between gap-2">
                      <Link className="text-link font-semibold" href={`${root}/${r.id}`}>
                        {r.caseNo} · {r.subject}
                      </Link>
                      <StatusBadge>{r.status}</StatusBadge>
                    </div>
                    <p className="mt-1 text-sm text-muted">
                      {r.type} · Created {date(r.createdAt, timeZone)} · Updated{' '}
                      {date(r.updatedAt, timeZone)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      {modal === 'create' && (
        <Dialog
          title="New Info Correction"
          close={() => {
            setModal(null);
          }}
          busy={action.isPending}
        >
          <form onSubmit={submit('create')} className="grid gap-3">
            <Field label="Subject">
              <input
                required
                maxLength={200}
                className="control"
                value={subject}
                onChange={(e) => {
                  setSubject(e.target.value);
                }}
              />
            </Field>
            <Field label="Details">
              <textarea
                required
                maxLength={2000}
                className="control"
                value={details}
                onChange={(e) => {
                  setDetails(e.target.value);
                }}
              />
            </Field>
            <Field label="Full name">
              <input
                className="control"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                }}
              />
            </Field>
            <Field label="Phone">
              <input
                className="control"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                }}
              />
            </Field>
            <Field label="Address">
              <textarea
                className="control"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                }}
              />
            </Field>
            <FormActions
              submit="Submit case"
              close={() => {
                setModal(null);
              }}
              busy={action.isPending}
              error={error}
            />
          </form>
        </Dialog>
      )}
      {(modal === 'approve' || modal === 'reject') && (
        <ConfirmDialog
          title={modal === 'approve' ? 'Approve case' : 'Reject case'}
          busy={action.isPending}
          close={() => {
            setModal(null);
          }}
          confirm={() => {
            action.mutate({ kind: modal });
          }}
          danger={modal === 'reject'}
        >
          <p>This decision is final.</p>
          {error && (
            <p role="alert" className="feedback">
              {error}
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
