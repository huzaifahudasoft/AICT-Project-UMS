'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Pencil } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { useAccount } from '@/components/portal/shell';
import { api, RequestError, single } from '@/lib/auth/client';
import { campusToUtc, utcToCampus } from '@/lib/time';
import { program } from '@/modules/catalog/dto';
import {
  advanced,
  advancement,
  enrollmentWindow,
  windowWrite,
  type TermDto,
  type WindowDto,
} from '@/modules/terms/dto';
import { Field } from '../catalog-ui';
import { Editor, State, type Actions } from './planning';

type Program = z.infer<typeof program>;
export type Period = Pick<TermDto, 'id' | 'code' | 'timezone'>;
type Props = { term: Period; programs: Program[]; actions: Actions };
function local(instant: string, zone: string) {
  const { date, minutes } = utcToCampus(instant, zone);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date}T${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}
function instant(value: string, zone: string) {
  try {
    return campusToUtc(
      value.slice(0, 10),
      Number(value.slice(11, 13)) * 60 + Number(value.slice(14, 16)),
      zone,
    ).toISOString();
  } catch {
    throw new RequestError(422, `Choose a valid, unambiguous time in ${zone}.`);
  }
}

export function Windows({
  rows,
  programs,
  edit,
}: {
  rows: WindowDto[];
  programs: Program[];
  edit?: (id: string) => void;
}) {
  if (!rows.length)
    return (
      <p className="p-5 text-sm text-muted">No enrollment windows configured for this term.</p>
    );
  return (
    <ul className="divide-y divide-line">
      {rows.map((w) => {
        const degree = programs.find((p) => p.id === w.programId);
        return (
          <li
            key={w.id}
            className={`grid items-center gap-x-3 gap-y-2 py-3 text-sm ${edit ? 'grid-cols-[1fr_auto_auto] px-5 md:grid-cols-[1fr_2fr_auto_auto]' : 'grid-cols-[1fr_auto]'}`}
          >
            <strong className="wrap-anywhere">{degree?.code ?? 'Program'}</strong>
            <div
              className={`col-span-full row-start-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted ${edit ? 'md:col-span-1 md:row-auto' : ''}`}
            >
              <time dateTime={w.opensAt}>{local(w.opensAt, w.timezone).replace('T', ' ')}</time>
              <ArrowRight size={14} aria-label="to" />
              <time dateTime={w.closesAt}>{local(w.closesAt, w.timezone).replace('T', ' ')}</time>
            </div>
            <State value={w.status} />
            {edit && (
              <button
                type="button"
                aria-label={`Edit ${degree?.code ?? 'program'} window`}
                className="icon-button"
                onClick={() => {
                  edit(w.programId);
                }}
              >
                <Pencil size={16} />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Programs({ items }: { items: Program[] }) {
  return (
    <>
      <option value="">Choose program</option>
      {items
        .filter((p) => p.status === 'ACTIVE')
        .map((p) => (
          <option key={p.id} value={p.id}>
            {p.code} · {p.name}
          </option>
        ))}
    </>
  );
}
const dateTime = z.string().min(1, 'Choose a date and time.');
const localFields = advancement
  .pick({ programId: true })
  .extend({ opensAt: dateTime, closesAt: dateTime });
export function ConfigureWindow({
  term,
  programs,
  actions,
  rows,
  programId,
}: Props & { rows: WindowDto[]; programId: string }) {
  const { auth } = useAccount();
  const defaults = (id: string) => {
    const current = rows.find((w) => w.termId === term.id && w.programId === id);
    return {
      values: {
        programId: id,
        opensAt: current ? local(current.opensAt, term.timezone) : '',
        closesAt: current ? local(current.closesAt, term.timezone) : '',
      },
      version: current?.version,
    };
  };
  const [current, setCurrent] = useState(() => defaults(programId));
  const form = useForm({
    resolver: zodResolver(localFields),
    defaultValues: current.values,
  });
  const {
    register,
    formState: { errors },
  } = form;
  function select(event: ChangeEvent<HTMLSelectElement>) {
    if (form.formState.isDirty && !window.confirm('Discard unsaved changes?')) {
      form.setValue('programId', current.values.programId);
      return;
    }
    const next = defaults(event.target.value);
    setCurrent(next);
    form.reset(next.values);
  }
  return (
    <Editor
      title="Configure window"
      submit="Save window"
      actions={actions}
      form={form}
      save={async (values) => {
        const parsed = windowWrite.safeParse({
          termId: term.id,
          programId: values.programId,
          opensAt: instant(values.opensAt, term.timezone),
          closesAt: instant(values.closesAt, term.timezone),
        });
        if (!parsed.success)
          throw new RequestError(422, 'Check the window times.', {
            closesAt: 'Closing time must be after opening time.',
          });
        await api('windows', single(enrollmentWindow), {
          auth,
          method: 'POST',
          body: parsed.data,
          ...(current.version && { version: current.version }),
        });
        return `Enrollment window saved for ${term.code}.`;
      }}
    >
      <p className="text-sm text-muted">
        <strong className="text-ink">{term.code}</strong> · Campus time ({term.timezone})
      </p>
      <Field label="Program" error={errors.programId?.message}>
        <select
          required
          className="control"
          aria-invalid={!!errors.programId}
          {...register('programId', { onChange: select })}
        >
          <Programs items={programs} />
        </select>
      </Field>
      {(['opensAt', 'closesAt'] as const).map((key) => (
        <Field
          key={key}
          label={key === 'opensAt' ? 'Opens at' : 'Closes at'}
          error={errors[key]?.message}
        >
          <input
            className="control"
            required
            type="datetime-local"
            disabled={!current.values.programId}
            aria-invalid={!!errors[key]}
            {...register(key)}
          />
        </Field>
      ))}
      <p className="text-sm text-muted">
        Registration can start before classes. It must close by the last day of the term.
      </p>
    </Editor>
  );
}

export function Advance({ term, programs, actions }: Props) {
  const { auth } = useAccount();
  const form = useForm({
    resolver: zodResolver(advancement),
    defaultValues: { programId: '', fromSemesterNo: 1 },
  });
  const {
    register,
    control,
    formState: { errors },
  } = form;
  const [programId, from] = useWatch({ control, name: ['programId', 'fromSemesterNo'] });
  const degree = programs.find((p) => p.id === programId);
  return (
    <Editor
      title="Advance semesters"
      submit="Advance students"
      actions={actions}
      form={form}
      save={async (body) => {
        const { data } = await api(`terms/${term.id}/advance-semesters`, single(advanced), {
          auth,
          method: 'POST',
          body,
        });
        return `Advanced ${String(data.advanced)} ${degree?.code ?? ''} ${data.advanced === 1 ? 'student' : 'students'} to semester ${String(body.fromSemesterNo + 1)}.`;
      }}
    >
      <p className="text-sm text-muted">
        {term.code} · Only active students outside an open registration window can advance.
      </p>
      <Field label="Program" error={errors.programId?.message}>
        <select
          className="control"
          required
          aria-invalid={!!errors.programId}
          {...register('programId', {
            onChange: () => {
              form.setValue('fromSemesterNo', 1);
            },
          })}
        >
          <Programs items={programs.filter((p) => p.totalSemesters > 1)} />
        </select>
      </Field>
      <Field label="From semester" error={errors.fromSemesterNo?.message}>
        <select
          className="control"
          required
          disabled={!degree}
          aria-invalid={!!errors.fromSemesterNo}
          {...register('fromSemesterNo', { valueAsNumber: true })}
        >
          {Array.from({ length: (degree?.totalSemesters ?? 1) - 1 }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>
      </Field>
      {degree && (
        <p className="rounded-lg bg-canvas p-4 text-sm">
          This moves all active {degree.code} students in semester {from} to semester {from + 1}.
          Other cohorts will not change.
        </p>
      )}
    </Editor>
  );
}
