'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import {
  ArrowRight,
  CalendarClock,
  CalendarPlus,
  GraduationCap,
  LockKeyhole,
  Play,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useAccount } from '@/components/portal/shell';
import { Dialog } from '@/components/ui/dialog';
import { ErrorState, LoadingSkeleton } from '@/components/ui/feedback';
import { ListPage } from '@/components/ui/list-page';
import { RecordPage } from '@/components/ui/record-page';
import { api, single, messageOf } from '@/lib/auth/client';
import { policy, program, type Policy } from '@/modules/catalog/dto';
import {
  term,
  termCreate,
  termDefaults,
  enrollmentWindow,
  type TermSearch,
  type TermDto,
  rolloverResult,
} from '@/modules/terms/dto';
import { Field, useOptions } from '../catalog-ui';
import { Confirm, Editor, State, usePlanning, type Actions } from './planning';
import { Advance, ConfigureWindow, Windows, type Period } from './windows';

type Target =
  'new' | TermDto | { mode: 'window'; programId: string } | { mode: 'advance'; term: Period };
const policyName = (p: Policy) => `${p.code} · Rev. ${String(p.revision)}`;
const dates = (t: TermDto) => (
  <span className="grid gap-1">
    <time dateTime={t.startDate}>{t.startDate}</time>
    <time className="text-muted" dateTime={t.endDate}>
      to {t.endDate}
    </time>
  </span>
);

export function Terms({ initial, timezone }: { initial: TermSearch; timezone: string }) {
  const { info } = useAccount();
  const active = info.terms.find((t) => t.status === 'ACTIVE');
  const [target, open] = useState<Target | null>(null);
  function close() {
    open(null);
  }
  const policies = useOptions('policies', policy);
  const terms = useOptions('terms', term);
  const programs = useOptions('programs', program);
  const windows = useOptions('windows', enrollmentWindow);
  const { notice, actions, table, query, update, create } = usePlanning(
    'terms',
    term,
    initial,
    termDefaults,
    close,
    [policies, programs, windows],
  );
  const degrees = programs.data ?? [];
  const rows = windows.data ?? [];
  const configure = (programId = '') => {
    open({ mode: 'window', programId });
  };
  const revision = (t: TermDto) => {
    const found = policies.data?.find((p) => p.id === t.policyId);
    return found ? policyName(found) : '—';
  };
  function advance(term: Period) {
    open({ mode: 'advance', term });
  }
  const status = query.status;
  return (
    <>
      {notice}
      <ListPage
        {...table}
        title="Terms"
        description="Manage teaching dates, policy revisions and program registration."
        primary={create(() => {
          open('new');
        })}
        placeholder="Search term codes"
        filterCount={1}
        filters={
          <select
            className="control"
            aria-label="Filter by status"
            value={status ?? ''}
            onChange={(e) => {
              update({ status: term.shape.status.options.find((s) => s === e.target.value) });
            }}
          >
            <option value="">All statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="ACTIVE">Active</option>
            <option value="CLOSED">Closed</option>
          </select>
        }
        chips={
          status
            ? [
                {
                  label: status,
                  remove: () => {
                    update({ status: undefined });
                  },
                },
              ]
            : []
        }
        columns={[
          {
            field: 'code',
            label: 'Term',
            width: 'w-[26%]',
            cell: (t) => (
              <>
                <strong>{t.code}</strong>
                <div className="mt-1 text-xs text-muted">{t.timezone}</div>
              </>
            ),
          },
          { field: 'startDate', label: 'Dates', width: 'w-[22%]', cell: dates },
          { label: 'Policy', cell: revision },
          {
            label: 'Status',
            field: 'status',
            width: 'w-[17%]',
            cell: (t) => <State value={t.status} />,
          },
        ]}
        name={(t) => t.code}
        open={open}
        summary={(t) => (
          <span className="grid gap-1 wrap-anywhere">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <strong>{t.code}</strong>
              <State value={t.status} />
            </span>
            <span>
              {t.startDate} – {t.endDate}
            </span>
            <span className="text-xs text-muted">{revision(t)}</span>
          </span>
        )}
      />
      {!table.loading && !table.error && (
        <section className="panel mt-6" aria-label="Enrollment windows">
          <div className="section-head">
            <div>
              <h2 className="subheading flex items-center gap-2">
                <CalendarClock className="text-action" size={19} />
                Enrollment windows
              </h2>
              <p className="mt-1 text-sm text-muted">
                {active
                  ? `${active.code} · ${active.timezone}`
                  : 'Activate a term to configure registration.'}
              </p>
            </div>
            {active && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="text-link inline-flex items-center gap-1.5 px-2"
                  onClick={() => {
                    advance(active);
                  }}
                >
                  <GraduationCap size={17} />
                  Advance semesters
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    configure();
                  }}
                >
                  <CalendarPlus size={17} />
                  Configure window
                </button>
              </div>
            )}
          </div>
          {active && (
            <Windows
              rows={rows.filter((w) => w.termId === active.id)}
              programs={degrees}
              edit={configure}
            />
          )}
        </section>
      )}
      {target === 'new' && (
        <CreateTerm actions={actions} policies={policies.data ?? []} timezone={timezone} />
      )}
      {target &&
        target !== 'new' &&
        ('mode' in target ? (
          target.mode === 'advance' ? (
            <Advance actions={actions} term={target.term} programs={degrees} />
          ) : (
            active && (
              <ConfigureWindow
                actions={actions}
                term={active}
                programs={degrees}
                rows={rows}
                programId={target.programId}
              />
            )
          )
        ) : (
          <Details
            row={target}
            revision={revision(target)}
            targets={terms.data ?? []}
            actions={actions}
            advance={() => {
              advance(target);
            }}
            configure={() => {
              configure();
            }}
          >
            <Windows rows={rows.filter((w) => w.termId === target.id)} programs={degrees} />
          </Details>
        ))}
    </>
  );
}

function Details({
  row,
  revision,
  targets,
  actions,
  advance,
  configure,
  children,
}: {
  row: TermDto;
  revision: string;
  targets: TermDto[];
  actions: Actions;
  advance: () => void;
  configure: () => void;
  children: React.ReactNode;
}) {
  const { auth } = useAccount();
  const [transition, setTransition] = useState<'activate' | 'close' | 'rollover'>();
  if (transition === 'rollover') return <Rollover row={row} targets={targets} actions={actions} />;
  if (transition)
    return (
      <Confirm
        title={transition === 'activate' ? 'Activate term' : 'Close term'}
        actions={actions}
        danger={transition === 'close'}
        send={async () => {
          const { data } = await api(`terms/${row.id}/${transition}`, single(term), {
            auth,
            method: 'POST',
            version: row.version,
            ...(transition === 'close' && { idempotencyKey: crypto.randomUUID() }),
          });
          return `${data.code} was ${data.status === 'ACTIVE' ? 'activated' : 'closed'}.`;
        }}
      >
        <strong>{row.code}</strong>
        <p className="mt-2 text-muted">
          {transition === 'activate'
            ? `Activation locks ${revision} and the ${row.timezone} time zone. Only one term can be active.`
            : 'Closing locks academic changes. All nonempty published sections need results and all withdrawals must be resolved. Draft schedules and invoices, unpublished plans and open withdrawals must also be resolved.'}
        </p>
      </Confirm>
    );
  return (
    <Dialog title="Term details" close={actions.close} drawer>
      <RecordPage
        title={row.code}
        subtitle={row.timezone}
        status={<State value={row.status} />}
        overview={
          <div className="grid gap-4 text-sm">
            <div className="rounded-lg bg-canvas p-4">
              <p className="font-medium">
                {row.startDate} – {row.endDate}
              </p>
              <p className="mt-1 text-muted">{revision}</p>
            </div>
            <Readiness id={row.id} />
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setTransition('rollover');
              }}
            >
              Rollover term
            </button>
            {row.status === 'CLOSED' ? (
              children
            ) : (
              <div className="flex flex-wrap gap-2">
                {row.status === 'DRAFT' ? (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      setTransition('activate');
                    }}
                  >
                    <Play size={16} />
                    Activate term
                  </button>
                ) : (
                  <button type="button" className="primary" onClick={configure}>
                    <CalendarPlus size={16} />
                    Configure window
                  </button>
                )}
                <button type="button" className="secondary" onClick={advance}>
                  Advance semesters
                </button>
                {row.status === 'ACTIVE' && (
                  <button
                    type="button"
                    className="secondary text-danger"
                    onClick={() => {
                      setTransition('close');
                    }}
                  >
                    <LockKeyhole size={16} />
                    Close term
                  </button>
                )}
              </div>
            )}
            <Link
              className="text-link inline-flex items-center gap-2"
              href={`/admin/academics?tab=offerings&termId=${row.id}`}
            >
              View offerings
              <ArrowRight size={16} />
            </Link>
          </div>
        }
      />
    </Dialog>
  );
}

const readiness = z.object({
  draftSlots: z.number(),
  draftInvoices: z.number(),
  unpublishedPlans: z.number(),
  incompletePlans: z.number(),
  openWithdrawalCases: z.number(),
  activeEnrollments: z.number(),
});
function Readiness({ id }: { id: string }) {
  const { auth } = useAccount();
  const query = useQuery({
    queryKey: ['term-readiness', id],
    queryFn: async ({ signal }) =>
      (await api(`terms/${id}/readiness`, single(readiness), { auth, signal })).data,
  });
  const labels = {
    draftSlots: 'Draft slots',
    draftInvoices: 'Draft invoices',
    unpublishedPlans: 'Unpublished plans',
    incompletePlans: 'Incomplete plans',
    openWithdrawalCases: 'Open withdrawals',
    activeEnrollments: 'Active enrollments',
  };
  return (
    <section aria-label="Term readiness" className="rounded-lg border border-line p-4">
      <h3 className="font-semibold">Term readiness</h3>
      {query.error ? (
        <ErrorState
          error={query.error}
          retry={() => {
            void query.refetch();
          }}
        />
      ) : query.data ? (
        <dl className="mt-3 grid grid-cols-2 gap-3">
          {Object.entries(query.data).map(([key, count]) => (
            <div key={key}>
              <dt className="text-muted">{labels[key as keyof typeof labels]}</dt>
              <dd className="font-semibold">{count}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <LoadingSkeleton list />
      )}
    </section>
  );
}
function Rollover({
  row,
  targets,
  actions,
}: {
  row: TermDto;
  targets: TermDto[];
  actions: Actions;
}) {
  const { auth } = useAccount();
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [key] = useState(() => crypto.randomUUID());
  async function submit() {
    setBusy(true);
    try {
      const { data } = await api(`terms/${row.id}/rollover`, single(rolloverResult), {
        auth,
        method: 'POST',
        body: { targetTermId: target },
        idempotencyKey: key,
      });
      actions.saved(`Rollover complete: ${String(data.copied)} draft offerings cloned.`);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }
  return (
    <Dialog title="Rollover term" close={actions.close} busy={busy}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="grid gap-4"
      >
        <p className="text-sm text-muted">
          Only the policy link and draft offerings are copied. No enrollments, slots, attendance,
          marks, results, invoices, receipts, cases or QA responses are copied.
        </p>
        <label className="field">
          Target draft term
          <select
            className="control"
            required
            value={target}
            onChange={(event) => {
              setTarget(event.target.value);
            }}
          >
            <option value="">Choose target term</option>
            {targets
              .filter((term) => term.status === 'DRAFT' && term.id !== row.id)
              .map((term) => (
                <option key={term.id} value={term.id}>
                  {term.code}
                </option>
              ))}
          </select>
        </label>
        {error && (
          <p role="alert" className="feedback">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy || !target} type="submit">
          {busy ? 'Rolling over…' : 'Rollover term'}
        </button>
      </form>
    </Dialog>
  );
}

function CreateTerm({
  actions,
  timezone,
  policies,
}: {
  actions: Actions;
  timezone: string;
  policies: Policy[];
}) {
  const { auth } = useAccount();
  const form = useForm({
    resolver: zodResolver(termCreate),
    defaultValues: { timezone, code: '', startDate: '', endDate: '', policyId: '' },
  });
  const {
    register,
    formState: { errors },
  } = form;
  return (
    <Editor
      title="Create draft term"
      submit="Create draft term"
      form={form}
      actions={actions}
      save={async (body) => {
        const { data } = await api('terms', single(term), { method: 'POST', auth, body });
        return `${data.code} was created as a draft.`;
      }}
    >
      <Field label="Term code" error={errors.code?.message}>
        <input
          className="control uppercase"
          required
          aria-invalid={!!errors.code}
          {...register('code')}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Start date" error={errors.startDate?.message}>
          <input
            className="control"
            required
            type="date"
            aria-invalid={!!errors.startDate}
            {...register('startDate')}
          />
        </Field>
        <Field label="End date" error={errors.endDate?.message}>
          <input
            className="control"
            required
            type="date"
            aria-invalid={!!errors.endDate}
            {...register('endDate')}
          />
        </Field>
      </div>
      <Field label="Time zone" error={errors.timezone?.message}>
        <input
          className="control"
          required
          aria-invalid={!!errors.timezone}
          {...register('timezone')}
        />
      </Field>
      <Field label="Policy revision" error={errors.policyId?.message}>
        <select
          className="control"
          required
          aria-invalid={!!errors.policyId}
          {...register('policyId')}
        >
          <option value="">Choose policy revision</option>
          {policies.map((p) => (
            <option key={p.id} value={p.id}>
              {policyName(p)}
            </option>
          ))}
        </select>
      </Field>
    </Editor>
  );
}
