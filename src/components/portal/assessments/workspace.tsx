'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Decimal } from 'decimal.js';
import { useState, type KeyboardEvent } from 'react';
import { z } from 'zod';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { Field, Saved } from '@/components/ui/form';
import { api, messageOf, single } from '@/lib/auth/client';
import { calculateWeightedScore, roundHalfUp } from '@/lib/decimal';
import { planRequest } from '@/modules/assessments/dto';
import { section } from '../attendance/types';
import { allPages } from '../options';
import { useAccount } from '../shell';

const item = z.object({
  key: z.string(),
  name: z.string(),
  group: z.enum(['QUIZ', 'ASSIGNMENT', 'MIDTERM', 'FINAL']),
  maximum: z.string(),
  weight: z.string(),
});
const plan = z.object({
  id: z.string(),
  offeringId: z.string(),
  status: z.enum(['DRAFT', 'LOCKED', 'PUBLISHED']),
  version: z.number(),
  items: item.array(),
});
const grid = z.object({
  plan: plan.nullable(),
  completeRoster: z.boolean(),
  rows: z.array(
    z.object({
      enrollmentId: z.string(),
      fullName: z.string(),
      rollOrEmpId: z.string(),
      scores: z.array(z.object({ itemKey: z.string(), score: z.string().nullable() })),
      total: z.string().nullable(),
    }),
  ),
});
type Item = z.infer<typeof item>;
type Grid = z.infer<typeof grid>;
const defaults: Item[] = [
  { key: 'quiz-1', name: 'Quiz 1', group: 'QUIZ', maximum: '10', weight: '10' },
  { key: 'assignment-1', name: 'Assignment 1', group: 'ASSIGNMENT', maximum: '20', weight: '20' },
  { key: 'midterm', name: 'Midterm', group: 'MIDTERM', maximum: '30', weight: '30' },
  { key: 'final', name: 'Final', group: 'FINAL', maximum: '40', weight: '40' },
];
export function AssessmentsWorkspace() {
  const { auth, user, info, termId } = useAccount();
  const term =
    info.terms.find((t) => t.id === termId) ?? info.terms.find((t) => t.status === 'ACTIVE');
  const [selected, setSelected] = useState('');
  const sections = useQuery({
    queryKey: ['assessments', 'sections', user.id],
    queryFn: ({ signal }) => allPages('attendance/sections', section, auth, signal),
    gcTime: 0,
  });
  const choices = sections.data?.filter((s) => !term || s.termId === term.id) ?? [];
  const offering = choices.find((s) => s.id === selected) ?? choices[0];
  const results = useQuery({
    queryKey: ['assessments', 'grid', user.id, offering?.id],
    queryFn: ({ signal }) =>
      api(`offerings/${offering?.id ?? ''}/marks`, single(grid), { auth, signal }),
    enabled: !!offering,
    gcTime: 0,
  });
  const error = sections.error ?? results.error;
  return (
    <div className="wrap-anywhere">
      <h1 className="heading">Assessments</h1>
      <p className="mt-1 mb-5 text-sm text-muted">
        Assessment plans and private draft marks · {term?.code}
      </p>
      {error ? (
        <ErrorState
          error={error}
          retry={() => {
            void sections.refetch();
            void results.refetch();
          }}
        />
      ) : !sections.data || (offering && !results.data) ? (
        <LoadingSkeleton list />
      ) : !offering ? (
        <div className="panel">
          <EmptyState title="No assigned sections">
            Choose a term with assigned offerings.
          </EmptyState>
        </div>
      ) : (
        <div className="grid gap-4">
          <div className="panel p-4">
            <Field label="Section">
              <select
                className="control"
                value={offering.id}
                onChange={(e) => {
                  setSelected(e.target.value);
                }}
              >
                {choices.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.courseCode} · {s.courseTitle} · {s.section}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {results.data && (
            <Editor
              key={`${offering.id}-${String(results.data.data.plan?.version ?? 0)}`}
              id={offering.id}
              initial={results.data.data}
              closed={term?.status === 'CLOSED'}
            />
          )}
        </div>
      )}
    </div>
  );
}
function Editor({ id, initial, closed }: { id: string; initial: Grid; closed: boolean }) {
  const { auth } = useAccount();
  const cache = useQueryClient();
  const [items, setItems] = useState<Item[]>(initial.plan?.items ?? defaults);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      initial.rows.flatMap((r) =>
        r.scores.map((s) => [`${r.enrollmentId}:${s.itemKey}`, s.score ?? '']),
      ),
    ),
  );
  const [notice, setNotice] = useState('');
  const locked = !!initial.plan && initial.plan.status !== 'DRAFT';
  const markItems = initial.plan?.items ?? [];
  const changed = initial.rows.flatMap((r) =>
    r.scores
      .filter(
        (score) => (values[`${r.enrollmentId}:${score.itemKey}`] ?? '') !== (score.score ?? ''),
      )
      .map((score) => ({
        enrollmentId: r.enrollmentId,
        itemKey: score.itemKey,
        score: values[`${r.enrollmentId}:${score.itemKey}`] || null,
      })),
  );
  const validation = planRequest.safeParse({ items });
  let sum = '—';
  try {
    sum = roundHalfUp(items.reduce((n, i) => n.plus(i.weight || '0'), new Decimal(0)));
  } catch {
    /* invalid input */
  }
  const invalid = (value: string, max: string) => {
    if (value === '') return false;
    try {
      return !/^(?:0|[1-9]\d{0,15})(?:\.\d{1,12})?$/.test(value) || new Decimal(value).gt(max);
    } catch {
      return true;
    }
  };
  const missing = initial.rows.reduce(
    (n, r) => n + markItems.filter((i) => !values[`${r.enrollmentId}:${i.key}`]).length,
    0,
  );
  const errors = initial.rows.reduce(
    (n, r) =>
      n +
      markItems.filter((i) => invalid(values[`${r.enrollmentId}:${i.key}`] ?? '', i.maximum))
        .length,
    0,
  );
  const planSave = useMutation({
    mutationFn: () =>
      api(`offerings/${id}/assessment-plan`, single(plan), {
        auth,
        method: 'PUT',
        body: { items },
      }),
    onSuccess: () => {
      setNotice('Assessment plan saved.');
      void cache.invalidateQueries({ queryKey: ['assessments', 'grid'] });
    },
  });
  const marksSave = useMutation({
    mutationFn: () =>
      api(
        `offerings/${id}/marks`,
        single(z.object({ saved: z.number(), completeRoster: z.boolean() })),
        {
          auth,
          method: 'PUT',
          body: {
            scores: changed,
          },
        },
      ),
    onSuccess: () => {
      setNotice('Draft marks saved.');
      void cache.invalidateQueries({ queryKey: ['assessments', 'grid'] });
    },
  });
  function update(index: number, field: keyof Item, value: string) {
    setItems(items.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
  }
  function move(event: KeyboardEvent<HTMLInputElement>, row: number, col: number) {
    const offsets: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      Enter: [1, 0],
    };
    const delta = offsets[event.key];
    if (!delta) return;
    event.preventDefault();
    document.getElementById(`mark-${String(row + delta[0])}-${String(col + delta[1])}`)?.focus();
  }
  return (
    <>
      <Saved message={notice} />
      <section className="panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="subheading">Assessment plan</h2>
          <StatusBadge tone={locked ? 'neutral' : 'good'}>
            {initial.plan?.status ?? 'DRAFT'}
          </StatusBadge>
        </div>
        <p className="mt-2 text-sm text-muted">
          Weights must total exactly 100%. Plans lock when the first score is entered.
        </p>
        <p className="mt-2" aria-live="polite">
          <StatusBadge tone={validation.success ? 'good' : 'danger'}>
            Total weight: {sum}%
          </StatusBadge>
        </p>
        <div className="mt-3 grid gap-3">
          {items.map((row, index) => (
            <fieldset
              className="grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-2 lg:grid-cols-5"
              key={index}
            >
              <legend className="px-1 text-sm font-semibold">Item {index + 1}</legend>
              <Field label="Key">
                <input
                  className="control"
                  value={row.key}
                  disabled={locked || closed}
                  onChange={(e) => {
                    update(index, 'key', e.target.value);
                  }}
                />
              </Field>
              <Field label="Name">
                <input
                  className="control"
                  value={row.name}
                  disabled={locked || closed}
                  onChange={(e) => {
                    update(index, 'name', e.target.value);
                  }}
                />
              </Field>
              <Field label="Group">
                <select
                  className="control"
                  value={row.group}
                  disabled={locked || closed}
                  onChange={(e) => {
                    update(index, 'group', e.target.value);
                  }}
                >
                  {['QUIZ', 'ASSIGNMENT', 'MIDTERM', 'FINAL'].map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </Field>
              <Field label="Maximum">
                <input
                  className="control"
                  inputMode="decimal"
                  value={row.maximum}
                  disabled={locked || closed}
                  onChange={(e) => {
                    update(index, 'maximum', e.target.value);
                  }}
                />
              </Field>
              <Field label="Weight %">
                <input
                  className="control"
                  inputMode="decimal"
                  value={row.weight}
                  disabled={locked || closed}
                  onChange={(e) => {
                    update(index, 'weight', e.target.value);
                  }}
                />
              </Field>
              {!locked && !closed && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setItems(items.filter((_, i) => i !== index));
                  }}
                >
                  Remove item {index + 1}
                </button>
              )}
            </fieldset>
          ))}
        </div>
        {!locked && !closed && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              className="secondary"
              type="button"
              onClick={() => {
                setItems([...items, { key: '', name: '', group: 'QUIZ', maximum: '', weight: '' }]);
              }}
            >
              Add item
            </button>
            <button
              className="primary"
              type="button"
              disabled={!validation.success || planSave.isPending}
              onClick={() => {
                planSave.mutate();
              }}
            >
              Save plan
            </button>
          </div>
        )}
        {planSave.error && (
          <p role="alert" className="feedback mt-3">
            {messageOf(planSave.error)}
          </p>
        )}
      </section>
      <section className="panel p-4 sm:p-5">
        <h2 className="subheading">Draft marks</h2>
        {!initial.plan ? (
          <p className="mt-3 text-sm text-muted">Save a valid plan before entering marks.</p>
        ) : !initial.rows.length ? (
          <EmptyState title="No enrolled students">
            Marks will appear when students enroll.
          </EmptyState>
        ) : (
          <>
            <p role="status" className="feedback my-3">
              {missing} missing cells · {errors} invalid cells. Blank means not entered; zero is a
              score.
            </p>
            <div
              role="region"
              aria-label="Scrollable marks matrix"
              tabIndex={0}
              className="overflow-x-auto"
            >
              <table className="data-table" aria-label="Draft marks grid">
                <thead>
                  <tr>
                    <th scope="col" className="sticky left-0 z-10 min-w-48 bg-surface">
                      Student
                    </th>
                    {markItems.map((i) => (
                      <th key={i.key} scope="col" className="min-w-32">
                        {i.name}
                        <span className="block text-xs text-muted">
                          Max {i.maximum} · {i.weight}%
                        </span>
                      </th>
                    ))}
                    <th scope="col">Draft total</th>
                  </tr>
                </thead>
                <tbody>
                  {initial.rows.map((r, ri) => {
                    const complete = markItems.every((i) => {
                      const v = values[`${r.enrollmentId}:${i.key}`] ?? '';
                      return !!v && !invalid(v, i.maximum);
                    });
                    const total = complete
                      ? roundHalfUp(
                          calculateWeightedScore(
                            markItems.map((i) => ({
                              score: values[`${r.enrollmentId}:${i.key}`] ?? '0',
                              max: i.maximum,
                              weight: i.weight,
                            })),
                          ),
                        )
                      : '—';
                    return (
                      <tr key={r.enrollmentId}>
                        <th scope="row" className="sticky left-0 z-10 bg-surface text-left">
                          {r.rollOrEmpId}
                          <span className="block text-xs font-normal">{r.fullName}</span>
                        </th>
                        {markItems.map((i, ci) => {
                          const cell = `${r.enrollmentId}:${i.key}`;
                          return (
                            <td key={i.key}>
                              <input
                                id={`mark-${String(ri)}-${String(ci)}`}
                                aria-label={`${r.fullName} ${i.name}`}
                                aria-invalid={invalid(values[cell] ?? '', i.maximum)}
                                className="control w-28"
                                type="number"
                                inputMode="decimal"
                                min="0"
                                max={i.maximum}
                                step="any"
                                disabled={closed || initial.plan?.status === 'PUBLISHED'}
                                value={values[cell] ?? ''}
                                onKeyDown={(e) => {
                                  move(e, ri, ci);
                                }}
                                onChange={(e) => {
                                  setValues({ ...values, [cell]: e.target.value });
                                }}
                              />
                            </td>
                          );
                        })}
                        <td>{total}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <button
              className="primary mt-4"
              type="button"
              disabled={
                closed ||
                initial.plan.status === 'PUBLISHED' ||
                errors > 0 ||
                !changed.length ||
                marksSave.isPending
              }
              onClick={() => {
                marksSave.mutate();
              }}
            >
              Save draft marks
            </button>
            {marksSave.error && (
              <p role="alert" className="feedback mt-3">
                {messageOf(marksSave.error)}
              </p>
            )}
          </>
        )}
      </section>
    </>
  );
}
