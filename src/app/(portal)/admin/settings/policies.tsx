'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { FileClock, GraduationCap, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useAccount } from '@/components/portal/shell';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { RecordPage } from '@/components/ui/record-page';
import { api, messageOf, single } from '@/lib/auth/client';
import { policy, policyCreate, type Policy } from '@/modules/catalog/dto';
import { Field, FormActions, Saved, useOptions, useUnsaved } from '../catalog-ui';

function Scale({ value }: { value: Policy }) {
  return (
    <RecordPage
      title={value.code}
      subtitle={`Revision ${String(value.revision)}`}
      status={
        value.active ? (
          <StatusBadge tone="good">Active term</StatusBadge>
        ) : (
          <StatusBadge icon={FileClock}>Saved revision</StatusBadge>
        )
      }
      overview={
        <>
          <dl className="mb-4 grid grid-cols-3 gap-2 rounded-xl bg-canvas p-4 text-xs text-muted">
            {[
              ['Attendance', `${value.threshold}%`],
              ['Credit cap', value.creditCap],
              ['QA minimum', value.qaMinimum],
            ].map(([name, n]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd className="mt-1 text-lg font-semibold text-ink">{n}</dd>
              </div>
            ))}
          </dl>
          <p className="mb-3 text-sm text-muted">
            All revisions are locked against editing. Create a new revision for future terms.
          </p>
          <table className="data-table" aria-label="Grade scale">
            <thead>
              <tr>
                <th scope="col">Minimum</th>
                <th scope="col">Grade</th>
                <th scope="col" className="text-right">
                  Points
                </th>
              </tr>
            </thead>
            <tbody>
              {value.bands.map((b) => (
                <tr key={b.min}>
                  <td>{b.min}%</td>
                  <th scope="row">{b.letter}</th>
                  <td className="text-right">{b.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      }
    />
  );
}

export function Policies() {
  const query = useOptions('policies', policy);
  const [id, setId] = useState('');
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState('');
  const cache = useQueryClient();
  const selected = query.data?.find((p) => p.id === id) ?? query.data?.[0];
  function saved(revision: Policy) {
    setId(revision.id);
    setNotice(
      `${revision.code} revision ${String(revision.revision)} saved. Existing terms are unchanged.`,
    );
    setCreating(false);
    void cache.invalidateQueries({ queryKey: ['catalog'] });
  }
  return (
    <section className="panel col-span-full wide:col-span-6">
      <div className="section-head">
        <h2 className="subheading flex items-center gap-2">
          <GraduationCap size={21} className="text-action" />
          Policy revisions
        </h2>
        <button
          type="button"
          className="text-link inline-flex items-center gap-1"
          onClick={() => {
            setCreating(true);
          }}
          disabled={query.isLoading || !!query.error}
        >
          <Plus size={17} />
          Create new revision
        </button>
      </div>
      {query.error ? (
        <ErrorState
          error={query.error}
          retry={() => {
            void query.refetch();
          }}
        />
      ) : !query.data ? (
        <LoadingSkeleton list />
      ) : (
        <div className="p-5">
          <Saved
            message={notice}
            dismiss={() => {
              setNotice('');
            }}
          />
          {selected ? (
            <>
              <label className="field mb-5">
                Policy revision
                <select
                  className="control"
                  value={selected.id}
                  onChange={(event) => {
                    setId(event.target.value);
                  }}
                >
                  {query.data.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · Revision {p.revision}
                    </option>
                  ))}
                </select>
              </label>
              <Scale value={selected} />
            </>
          ) : (
            <EmptyState title="No policies yet">
              Create a revision before setting up an academic term.
            </EmptyState>
          )}
        </div>
      )}
      {creating && (
        <Revision
          base={selected}
          close={() => {
            setCreating(false);
          }}
          saved={saved}
        />
      )}
    </section>
  );
}

function Revision({
  base,
  close,
  saved,
}: {
  base: Policy | undefined;
  close: () => void;
  saved: (value: Policy) => void;
}) {
  const { auth } = useAccount();
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    resolver: zodResolver(policyCreate),
    defaultValues: base
      ? {
          code: base.code,
          threshold: base.threshold,
          creditCap: base.creditCap,
          qaMinimum: base.qaMinimum,
          bands: base.bands,
        }
      : { bands: [{ min: '0', letter: 'F', points: '0.00' }] },
  });
  const { fields, insert, remove } = useFieldArray({ control, name: 'bands' });
  useUnsaved(isDirty);
  function dismiss() {
    if (!isDirty || window.confirm('Discard unsaved changes?')) close();
  }
  const submit = handleSubmit(async (body) => {
    try {
      const { data } = await api('policies', single(policy), { method: 'POST', auth, body });
      saved(data);
    } catch (error) {
      setError('root', { message: messageOf(error) });
    }
  });
  return (
    <Dialog title="Create new revision" close={dismiss} busy={isSubmitting}>
      <form
        noValidate
        method="post"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <p className="mb-4 text-sm text-muted">
          Save a new scale for future terms. Previous revisions cannot be changed.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Policy code" error={errors.code?.message}>
            <input
              required
              className="control uppercase"
              aria-invalid={!!errors.code}
              {...register('code')}
            />
          </Field>
          <Field label="Attendance threshold (%)" error={errors.threshold?.message}>
            <input
              required
              className="control"
              inputMode="decimal"
              aria-invalid={!!errors.threshold}
              {...register('threshold')}
            />
          </Field>
          <Field label="Credit cap" error={errors.creditCap?.message}>
            <input
              required
              className="control"
              type="number"
              min={1}
              max={30}
              aria-invalid={!!errors.creditCap}
              {...register('creditCap', { valueAsNumber: true })}
            />
          </Field>
          <Field label="QA minimum" error={errors.qaMinimum?.message}>
            <input
              required
              className="control"
              type="number"
              min={5}
              aria-invalid={!!errors.qaMinimum}
              {...register('qaMinimum', { valueAsNumber: true })}
            />
          </Field>
        </div>
        <div className="mt-4 flex items-center justify-between gap-2">
          <h3 className="font-semibold">Grade scale</h3>
          <button
            type="button"
            className="text-link inline-flex items-center gap-1"
            disabled={fields.length >= 16}
            onClick={() => {
              insert(fields.length - 1, { min: '', letter: '', points: '' });
            }}
          >
            <Plus size={15} />
            Add band
          </button>
        </div>
        <p className="mb-2 text-xs text-muted">
          Order minimums from highest to lowest, ending at 0. Points range from 0.00 to 4.00.
        </p>
        {errors.bands && (
          <p role="alert" className="feedback">
            {errors.bands.root?.message ??
              errors.bands.message ??
              'Check the highlighted grade bands.'}
          </p>
        )}
        <table
          className="mobile-bands w-full table-fixed text-left text-sm"
          aria-label="Grade bands"
        >
          <thead className="text-xs text-muted">
            <tr>
              <th scope="col" className="w-[34%]">
                Min. %
              </th>
              <th scope="col">Grade</th>
              <th scope="col">Points</th>
              <th scope="col" className="w-11">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {fields.map((f, i) => (
              <tr key={f.id}>
                {(['min', 'letter', 'points'] as const).map((key) => {
                  const error = errors.bands?.[i]?.[key];
                  return (
                    <td key={key} className="py-1 pr-1 align-top">
                      <input
                        className="control px-2"
                        required
                        aria-label={`${{ min: 'Minimum', letter: 'Grade', points: 'Points' }[key]} ${String(i + 1)}`}
                        aria-invalid={!!error}
                        inputMode={key === 'letter' ? 'text' : 'decimal'}
                        {...register(
                          `bands.${String(i)}.${key}` as `bands.${number}.${typeof key}`,
                        )}
                      />
                      {error && <span className="text-xs text-danger">{error.message}</span>}
                    </td>
                  );
                })}
                <td>
                  <button
                    type="button"
                    className="icon-button hover:text-danger"
                    aria-label={`Remove band ${String(i + 1)}`}
                    disabled={fields.length === 1}
                    onClick={() => {
                      remove(i);
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <FormActions
          submit="Save revision"
          busy={isSubmitting}
          close={dismiss}
          error={errors.root?.message}
        />
      </form>
    </Dialog>
  );
}
