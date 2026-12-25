'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { useState, type SyntheticEvent } from 'react';
import { z } from 'zod';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { api, messageOf, single } from '@/lib/auth/client';
import { allPages } from '../options';
import { useAccount } from '../shell';
import { timeZoneLabel, useTimeZone } from '@/lib/time/context';
import { localDateTime, localDateTimeToUtc } from '@/lib/time';

const question = z.object({ key: z.string(), label: z.string() });
const formSchema = z.object({
  id: z.string(),
  offeringId: z.string(),
  termId: z.string(),
  termCode: z.string(),
  courseCode: z.string(),
  courseTitle: z.string(),
  section: z.string(),
  opensAt: z.string(),
  closesAt: z.string(),
  status: z.enum(['OPEN', 'UPCOMING', 'CLOSED']),
  questions: z.array(question),
  minimum: z.number(),
  version: z.number(),
  submitted: z.boolean().optional(),
  responseCount: z.number().nullable().optional(),
  suppressed: z.boolean().optional(),
});
const summarySchema = z.object({
  suppressed: z.boolean(),
  responseCount: z.number().nullable(),
  averages: z.record(z.string(), z.string()).nullable(),
  distribution: z.record(z.string(), z.record(z.string(), z.number())).nullable(),
});
type Form = z.infer<typeof formSchema>;
type Choice = { id: string; label: string; termId: string };
const date = (value: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value));

export function QaWorkspace({
  id,
  choices,
  terms,
}: {
  id?: string | undefined;
  choices: Choice[];
  terms: { id: string; label: string }[];
}) {
  const { user, auth } = useAccount();
  const timeZone = useTimeZone();
  const cache = useQueryClient();
  const student = user.role === 'STUDENT';
  const admin = user.role === 'ADMIN';
  const root = `/${user.role.toLowerCase()}/qa`;
  const [status, setStatus] = useState('');
  const [term, setTerm] = useState('');
  const [offering, setOffering] = useState('');
  const [modal, setModal] = useState<'create' | 'edit' | 'submit' | null>(null);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [sent, setSent] = useState(false);
  const query = useQuery({
    queryKey: ['qa', user.id, id ?? 'list'],
    queryFn: async ({ signal }) =>
      id
        ? (await api(`qa/forms/${id}`, single(formSchema), { auth, signal })).data
        : allPages('qa/forms', formSchema, auth, signal),
  });
  const row = query.data && !Array.isArray(query.data) ? query.data : null;
  const summary = useQuery({
    queryKey: ['qa-summary', user.id, id],
    enabled: !!id && !!row && !student && row.status === 'CLOSED',
    queryFn: async ({ signal }) =>
      (await api(`qa/forms/${id ?? ''}/summary`, single(summarySchema), { auth, signal })).data,
  });
  const submit = useMutation({
    mutationFn: async () =>
      api(
        `qa/forms/${id ?? ''}/responses`,
        single(z.object({ formId: z.string(), submitted: z.boolean() })),
        {
          method: 'POST',
          auth,
          body: { ratings: row?.questions.map((q) => ({ key: q.key, value: ratings[q.key] })) },
        },
      ),
    onSuccess: async () => {
      setRatings({});
      setSent(true);
      setModal(null);
      await cache.invalidateQueries({ queryKey: ['qa', user.id] });
    },
  });
  if (query.isPending) return <LoadingSkeleton />;
  if (query.error)
    return (
      <ErrorState
        error={query.error}
        retry={() => {
          void query.refetch();
        }}
      />
    );
  if (!id && Array.isArray(query.data)) {
    const rows = query.data.filter(
      (r) =>
        (!status || r.status === status) &&
        (!term || r.termId === term) &&
        (!offering || r.offeringId === offering),
    );
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="heading">Course feedback</h1>
            <p className="text-muted">Anonymous course feedback and aggregate summaries.</p>
          </div>
          {admin && (
            <button
              className="primary"
              onClick={() => {
                setModal('create');
              }}
            >
              Create QA form
            </button>
          )}
        </div>
        <div className="panel flex flex-wrap gap-3 p-4">
          <label>
            Status{' '}
            <select
              className="control"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
              }}
            >
              <option value="">All statuses</option>
              {['UPCOMING', 'OPEN', 'CLOSED'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          {admin && (
            <>
              <label>
                Term{' '}
                <select
                  className="control"
                  value={term}
                  onChange={(e) => {
                    setTerm(e.target.value);
                  }}
                >
                  <option value="">All terms</option>
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Offering{' '}
                <select
                  className="control"
                  value={offering}
                  onChange={(e) => {
                    setOffering(e.target.value);
                  }}
                >
                  <option value="">All offerings</option>
                  {choices.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </div>
        {rows.length === 0 ? (
          <div className="panel">
            <EmptyState title="No feedback forms">No forms match your selection.</EmptyState>
          </div>
        ) : (
          <div className="grid gap-3">
            {rows.map((r) => (
              <article key={r.id} className="panel space-y-2 p-4">
                <h2 className="font-semibold">
                  <Link className="text-link" href={`${root}/${r.id}`}>
                    {r.courseCode} · {r.courseTitle} · {r.section}
                  </Link>
                </h2>
                <p className="text-sm text-muted">
                  {r.termCode} · {date(r.opensAt, timeZone)} – {date(r.closesAt, timeZone)} (
                  {timeZoneLabel(timeZone)})
                </p>
                <div className="flex flex-wrap gap-2">
                  <StatusBadge>{r.status}</StatusBadge>
                  {student ? (
                    <StatusBadge>{r.submitted ? 'Submitted' : 'Pending'}</StatusBadge>
                  ) : (
                    <>
                      <StatusBadge>Minimum {r.minimum}</StatusBadge>
                      <StatusBadge>
                        {r.suppressed ? 'Suppressed' : `${String(r.responseCount)} responses`}
                      </StatusBadge>
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
        {modal === 'create' && (
          <Editor
            choices={choices}
            close={() => {
              setModal(null);
            }}
            saved={() => {
              setModal(null);
              void cache.invalidateQueries({ queryKey: ['qa', user.id] });
            }}
          />
        )}
      </div>
    );
  }
  if (!row) return null;
  return (
    <div className="space-y-5">
      <Link className="text-link" href={root}>
        ← Course feedback
      </Link>
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h1 className="heading">
            {row.courseCode} · {row.courseTitle} · {row.section}
          </h1>
          <p className="text-muted">
            {row.termCode} · {date(row.opensAt, timeZone)} – {date(row.closesAt, timeZone)} (
            {timeZoneLabel(timeZone)})
          </p>
          <StatusBadge>{row.status}</StatusBadge>
        </div>
        {admin && row.status === 'UPCOMING' && (
          <button
            className="secondary"
            onClick={() => {
              setModal('edit');
            }}
          >
            Edit form
          </button>
        )}
      </div>
      {student ? (
        <section className="panel space-y-4 p-4">
          <h2 className="text-lg font-semibold">Anonymous submission</h2>
          <p>
            Participation is stored separately from anonymous answers. Responses cannot be edited or
            viewed after submission.
          </p>
          {sent || row.submitted ? (
            <div role="status">
              <StatusBadge tone="good">Submitted</StatusBadge>
              <p>Thank you. Your anonymous feedback has been submitted.</p>
            </div>
          ) : row.status !== 'OPEN' ? (
            <p>This feedback window is not open.</p>
          ) : (
            <>
              <div className="space-y-5">
                {row.questions.map((q) => (
                  <fieldset key={q.key}>
                    <legend className="font-medium">{q.label}</legend>
                    <div className="flex flex-wrap gap-2">
                      {[1, 2, 3, 4, 5].map((v) => (
                        <label
                          key={v}
                          className="flex min-h-11 min-w-11 items-center justify-center gap-1 rounded border border-line p-2"
                        >
                          <input
                            type="radio"
                            name={q.key}
                            value={v}
                            checked={ratings[q.key] === v}
                            onChange={() => {
                              setRatings({ ...ratings, [q.key]: v });
                            }}
                          />
                          {v}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
              <button
                className="primary"
                disabled={row.questions.some((q) => !ratings[q.key])}
                onClick={() => {
                  setModal('submit');
                }}
              >
                Submit feedback
              </button>
            </>
          )}
        </section>
      ) : (
        <section className="panel p-4">
          <h2 className="text-lg font-semibold">Aggregate summary</h2>
          {row.status !== 'CLOSED' ? (
            <EmptyState icon={LockKeyhole} title="Summary suppressed">
              Averages and distributions remain hidden until the feedback window closes and at least{' '}
              {row.minimum} responses are received.
            </EmptyState>
          ) : summary.isPending ? (
            <LoadingSkeleton list />
          ) : summary.error ? (
            <ErrorState
              error={summary.error}
              retry={() => {
                void summary.refetch();
              }}
            />
          ) : summary.data.suppressed ? (
            <EmptyState icon={LockKeyhole} title="Summary suppressed">
              Averages and distributions remain hidden until at least {row.minimum} responses are
              received.
            </EmptyState>
          ) : (
            <>
              <p className="my-3">{summary.data.responseCount} responses</p>
              <div className="space-y-6">
                {row.questions.map((q) => (
                  <div key={q.key}>
                    <h3 className="font-semibold">{q.label}</h3>
                    <p>Average: {summary.data.averages?.[q.key]}</p>
                    <div aria-label={`${q.label} distribution`} className="space-y-1">
                      {[1, 2, 3, 4, 5].map((v) => {
                        const n = summary.data.distribution?.[q.key]?.[String(v)] ?? 0;
                        return (
                          <div key={v} className="flex items-center gap-2">
                            <span>{v}</span>
                            <div className="h-3 flex-1 rounded bg-canvas">
                              <div
                                className="h-3 rounded bg-action"
                                style={{
                                  width: `${String((n / (summary.data.responseCount || 1)) * 100)}%`,
                                }}
                              />
                            </div>
                            <span>{n}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}
      {modal === 'submit' && (
        <ConfirmDialog
          title="Submit feedback"
          busy={submit.isPending}
          close={() => {
            setModal(null);
          }}
          confirm={() => {
            submit.mutate();
          }}
        >
          <p>Submit your anonymous answers? You cannot edit or view them afterward.</p>
          {submit.error && <p role="alert">{messageOf(submit.error)}</p>}
        </ConfirmDialog>
      )}
      {modal === 'edit' && (
        <Editor
          row={row}
          choices={choices}
          close={() => {
            setModal(null);
          }}
          saved={() => {
            setModal(null);
            void cache.invalidateQueries({ queryKey: ['qa', user.id] });
          }}
        />
      )}
    </div>
  );
}

function Editor({
  row,
  choices,
  close,
  saved,
}: {
  row?: Form;
  choices: Choice[];
  close: () => void;
  saved: () => void;
}) {
  const { auth } = useAccount();
  const timeZone = useTimeZone();
  const [offering, setOffering] = useState(row?.offeringId ?? '');
  const [opens, setOpens] = useState(row ? localDateTime(row.opensAt, timeZone) : '');
  const [closes, setCloses] = useState(row ? localDateTime(row.closesAt, timeZone) : '');
  const [minimum, setMinimum] = useState(row?.minimum ?? 5);
  const [questions, setQuestions] = useState(row?.questions ?? [{ key: '', label: '' }]);
  const [validation, setValidation] = useState('');
  const mutation = useMutation({
    mutationFn: async () =>
      api(
        row ? `qa/forms/${row.id}` : 'qa/forms',
        single(z.object({ id: z.string(), version: z.number() })),
        {
          method: row ? 'PATCH' : 'POST',
          auth,
          ...(row && { version: row.version }),
          body: {
            ...(!row && { offeringId: offering }),
            opensAt: localDateTimeToUtc(opens, timeZone),
            closesAt: localDateTimeToUtc(closes, timeZone),
            minimum,
            questions,
          },
        },
      ),
    onSuccess: saved,
  });
  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const keys = questions.map((q) => q.key.trim());
    if (
      minimum < 5 ||
      !Number.isInteger(minimum) ||
      keys.some((k) => !k) ||
      new Set(keys).size !== keys.length ||
      questions.some((q) => !q.label.trim()) ||
      !opens ||
      !closes ||
      opens >= closes
    ) {
      setValidation(
        'Provide unique question keys, labels, valid dates and a minimum of at least 5.',
      );
      return;
    }
    setValidation('');
    mutation.mutate();
  }
  return (
    <Dialog title={row ? 'Edit QA form' : 'Create QA form'} close={close} busy={mutation.isPending}>
      <form onSubmit={submit} className="max-h-[65dvh] space-y-3 overflow-y-auto">
        {!row && (
          <label className="block">
            Offering
            <select
              className="control"
              required
              value={offering}
              onChange={(e) => {
                setOffering(e.target.value);
              }}
            >
              <option value="">Select offering</option>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          Opens at ({timeZoneLabel(timeZone)})
          <input
            className="control"
            type="datetime-local"
            required
            value={opens}
            onChange={(e) => {
              setOpens(e.target.value);
            }}
          />
        </label>
        <label className="block">
          Closes at ({timeZoneLabel(timeZone)})
          <input
            className="control"
            type="datetime-local"
            required
            value={closes}
            onChange={(e) => {
              setCloses(e.target.value);
            }}
          />
        </label>
        <label className="block">
          Minimum responses
          <input
            className="control"
            type="number"
            min="5"
            max="100000"
            required
            value={minimum}
            onChange={(e) => {
              setMinimum(Number(e.target.value));
            }}
          />
        </label>
        <h3 className="font-semibold">Questions</h3>
        {questions.map((q, i) => (
          <div key={i} className="space-y-2 rounded border border-line p-3">
            <label className="block">
              Key
              <input
                className="control"
                required
                maxLength={64}
                value={q.key}
                onChange={(e) => {
                  setQuestions(
                    questions.map((x, n) => (n === i ? { ...x, key: e.target.value } : x)),
                  );
                }}
              />
            </label>
            <label className="block">
              Label
              <input
                className="control"
                required
                maxLength={200}
                value={q.label}
                onChange={(e) => {
                  setQuestions(
                    questions.map((x, n) => (n === i ? { ...x, label: e.target.value } : x)),
                  );
                }}
              />
            </label>
            {questions.length > 1 && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setQuestions(questions.filter((_, n) => n !== i));
                }}
              >
                Remove question
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="secondary"
          disabled={questions.length >= 50}
          onClick={() => {
            setQuestions([...questions, { key: '', label: '' }]);
          }}
        >
          Add question
        </button>
        {(validation || mutation.error) && (
          <p role="alert">{validation || messageOf(mutation.error)}</p>
        )}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={mutation.isPending}>
            Save form
          </button>
        </div>
      </form>
    </Dialog>
  );
}
