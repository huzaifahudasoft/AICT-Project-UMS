'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Pencil, Send } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { Roster } from '@/components/portal/enrollment/roster';
import { useAccount } from '@/components/portal/shell';
import { Dialog } from '@/components/ui/dialog';
import { ListPage } from '@/components/ui/list-page';
import { RecordPage } from '@/components/ui/record-page';
import { api, single } from '@/lib/auth/client';
import { course, program, type CourseDto } from '@/modules/catalog/dto';
import {
  offering,
  offeringCreate,
  offeringDefaults,
  term,
  type OfferingDto,
  type OfferingSearch,
  type TermDto,
} from '@/modules/terms/dto';
import { directoryEntry } from '@/modules/users/dto';
import { Field, useOptions } from '../catalog-ui';
import { Confirm, Editor, State, usePlanning, type Actions } from './planning';

const teacher = directoryEntry.transform(({ id, fullName, status }) => ({ id, fullName, status }));
type Choices = {
  terms: TermDto[];
  programs: z.infer<typeof program>[];
  courses: CourseDto[];
  teachers: z.infer<typeof teacher>[];
};
function labels(row: OfferingDto, choices: Choices) {
  const subject = choices.courses.find((c) => c.id === row.courseId);
  return {
    name: `${subject?.code ?? 'Course'} · ${row.section}`,
    title: subject?.title,
    period: choices.terms.find((t) => t.id === row.termId),
    degree: choices.programs.find((p) => p.id === row.programId)?.code,
    instructor: choices.teachers.find((t) => t.id === row.teacherId)?.fullName,
  };
}

export function Offerings({ initial }: { initial: OfferingSearch }) {
  const [target, open] = useState<OfferingDto | 'new' | null>(null);
  const terms = useOptions('terms', term);
  const programs = useOptions('programs', program);
  const courses = useOptions('courses', course);
  const teachers = useOptions('users?role=TEACHER', teacher);
  const { query, update, actions, notice, table, create } = usePlanning(
    'offerings',
    offering,
    initial,
    offeringDefaults,
    () => {
      open(null);
    },
    [terms, programs, courses, teachers],
  );
  const choices: Choices = {
    terms: terms.data ?? [],
    programs: programs.data ?? [],
    courses: courses.data ?? [],
    teachers: teachers.data ?? [],
  };
  const { termId, programId, status, semesterNo, teacherId } = query;
  const chips = [];
  if (termId)
    chips.push({
      label: choices.terms.find((t) => t.id === termId)?.code ?? 'Term',
      remove: () => {
        update({ termId: undefined });
      },
    });
  if (programId)
    chips.push({
      label: choices.programs.find((p) => p.id === programId)?.code ?? 'Program',
      remove: () => {
        update({ programId: undefined });
      },
    });
  if (status)
    chips.push({
      label: status,
      remove: () => {
        update({ status: undefined });
      },
    });
  if (semesterNo)
    chips.push({
      label: `Semester ${String(semesterNo)}`,
      remove: () => {
        update({ semesterNo: undefined });
      },
    });
  if (teacherId)
    chips.push({
      label: choices.teachers.find((t) => t.id === teacherId)?.fullName ?? 'Teacher',
      remove: () => {
        update({ teacherId: undefined });
      },
    });
  const text = (row: OfferingDto) => labels(row, choices);
  return (
    <>
      {notice}
      <ListPage
        {...table}
        title="Offerings"
        description="Assign teachers and manage section capacity and publication."
        primary={create(() => {
          open('new');
        })}
        placeholder="Search courses or sections"
        chips={chips}
        filters={
          <>
            <select
              className="control"
              aria-label="Filter by term"
              value={termId ?? ''}
              onChange={(e) => {
                update({ termId: e.target.value || undefined });
              }}
            >
              <option value="">All terms</option>
              {choices.terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code}
                </option>
              ))}
            </select>
            <select
              className="control"
              aria-label="Filter by program"
              value={programId ?? ''}
              onChange={(e) => {
                update({ programId: e.target.value || undefined });
              }}
            >
              <option value="">All programs</option>
              {choices.programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code}
                </option>
              ))}
            </select>
            <select
              className="control"
              aria-label="Filter by status"
              value={status ?? ''}
              onChange={(e) => {
                update({ status: offering.shape.status.options.find((s) => s === e.target.value) });
              }}
            >
              <option value="">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </>
        }
        columns={[
          {
            label: 'Section',
            field: 'section',
            cell: (r) => (
              <>
                <strong>{text(r).name}</strong>
                <div className="mt-1 text-xs text-muted">{text(r).title}</div>
              </>
            ),
          },
          {
            label: 'Term / program',
            width: 'w-[23%]',
            cell: (r) => (
              <>
                {text(r).period?.code}
                <div className="mt-1 text-xs text-muted">
                  {text(r).degree} · Sem. {r.semesterNo}
                </div>
              </>
            ),
          },
          { label: 'Teacher', width: 'w-[17%]', cell: (r) => text(r).instructor },
          {
            label: 'Seats',
            field: 'capacity',
            width: 'w-[12%]',
            cell: (r) => (
              <span title="Enrolled / capacity">
                {r.occupied} / {r.capacity}
              </span>
            ),
          },
          {
            label: 'Status',
            field: 'status',
            width: 'w-[19%]',
            cell: (r) => <State value={r.status} />,
          },
        ]}
        name={(r) => text(r).name}
        open={open}
        summary={(r) => (
          <span className="grid gap-1 wrap-anywhere">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <strong>{text(r).name}</strong>
              <State value={r.status} />
            </span>
            <span>{text(r).title}</span>
            <span className="text-xs text-muted">
              {text(r).period?.code} · {text(r).degree} · Sem. {r.semesterNo}
            </span>
            <span className="text-xs text-muted">
              {text(r).instructor} · {r.occupied} / {r.capacity} seats
            </span>
          </span>
        )}
      />
      {target === 'new' ? (
        <OfferingForm choices={choices} actions={actions} filters={query} />
      ) : (
        target && <Details row={target} choices={choices} actions={actions} />
      )}
    </>
  );
}

type Props = { choices: Choices; actions: Actions };
function Details({ row, actions, choices }: Props & { row: OfferingDto }) {
  const { auth } = useAccount();
  const { name, title, instructor, period, degree } = labels(row, choices);
  const [action, setAction] = useState<'edit' | 'publish'>();
  if (action === 'edit') return <OfferingForm choices={choices} actions={actions} row={row} />;
  if (action === 'publish')
    return (
      <Confirm
        title="Publish offering"
        actions={actions}
        send={async () => {
          await api(`offerings/${row.id}/publish`, single(offering), {
            auth,
            method: 'POST',
            version: row.version,
          });
          return `${name} was published for ${period?.code ?? 'this term'}.`;
        }}
      >
        <strong>
          {name} · {period?.code}
        </strong>
        <p className="mt-2 text-muted">
          Publish this section with {instructor} and {row.capacity} seats? A class slot is required.
          Publication freezes the current course credits.
        </p>
      </Confirm>
    );
  const writable = period && period.status !== 'CLOSED' && row.status !== 'ARCHIVED';
  return (
    <Dialog title="Offering details" close={actions.close} drawer>
      <RecordPage
        title={name}
        subtitle={title}
        status={<State value={row.status} />}
        tabs={
          row.status === 'DRAFT'
            ? []
            : [{ label: 'Roster', content: <Roster offeringId={row.id} /> }]
        }
        overview={
          <>
            <dl className="mb-4 grid grid-cols-2 gap-4 rounded-xl bg-canvas p-4 text-sm">
              {[
                ['Term', period?.code],
                ['Program', degree],
                ['Teacher', instructor],
                ['Semester', row.semesterNo],
                ['Enrolled / capacity', `${String(row.occupied)} / ${String(row.capacity)}`],
                ['Credits', row.credits],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="mt-1 font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
            {writable ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setAction('edit');
                  }}
                >
                  <Pencil size={16} />
                  {row.status === 'DRAFT' ? 'Edit offering' : 'Edit capacity'}
                </button>
                {row.status === 'DRAFT' && (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      setAction('publish');
                    }}
                  >
                    <Send size={16} />
                    Publish offering
                  </button>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted">This offering is read-only.</p>
            )}
          </>
        }
      />
    </Dialog>
  );
}

function OfferingForm({
  choices,
  actions,
  row,
  filters,
}: Props & { row?: OfferingDto; filters?: OfferingSearch }) {
  const { auth } = useAccount();
  const periods = choices.terms.filter((t) => t.status !== 'CLOSED');
  const programs = choices.programs.filter((p) => p.status === 'ACTIVE');
  const teachers = choices.teachers.filter((t) => t.status === 'ACTIVE');
  const published = row?.status === 'PUBLISHED';
  const title = published ? 'Edit capacity' : row ? 'Edit offering' : 'Create draft offering';
  const form = useForm({
    resolver: zodResolver(offeringCreate),
    defaultValues: {
      termId:
        row?.termId ??
        periods.find((t) => t.id === filters?.termId)?.id ??
        periods.find((t) => t.status === 'ACTIVE')?.id ??
        '',
      programId: row?.programId ?? programs.find((p) => p.id === filters?.programId)?.id ?? '',
      courseId: row?.courseId ?? '',
      semesterNo: row?.semesterNo ?? 1,
      teacherId: row?.teacherId ?? '',
      section: row?.section ?? 'A',
      capacity: row?.capacity ?? NaN,
    },
  });
  const {
    register,
    control,
    formState: { errors },
  } = form;
  const programId = useWatch({ control, name: 'programId' });
  const degree = programs.find((p) => p.id === programId);
  const courses = choices.courses.filter(
    (c) => c.status === 'ACTIVE' && c.departmentId === degree?.departmentId,
  );
  function changeProgram(event: ChangeEvent<HTMLSelectElement>) {
    if (event.target.value !== programId) {
      form.setValue('courseId', '');
      form.setValue('semesterNo', 1);
    }
  }
  return (
    <Editor
      title={title}
      submit={row ? 'Save changes' : 'Create draft offering'}
      form={form}
      actions={actions}
      save={async (values) => {
        const { teacherId, section, capacity } = values;
        const { data } = await api(row ? `offerings/${row.id}` : 'offerings', single(offering), {
          auth,
          method: row ? 'PATCH' : 'POST',
          ...(row && { version: row.version }),
          body: !row ? values : published ? { capacity } : { teacherId, section, capacity },
        });
        return `${labels(data, choices).name} was ${row ? 'updated' : 'created as a draft'}.`;
      }}
    >
      {row ? (
        <p className="text-sm text-muted">
          {labels(row, choices).name} · {row.occupied} enrolled
        </p>
      ) : (
        <>
          <Field label="Term" error={errors.termId?.message}>
            <select
              className="control"
              required
              aria-invalid={!!errors.termId}
              {...register('termId')}
            >
              <option value="">Choose term</option>
              {periods.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Program" error={errors.programId?.message}>
            <select
              className="control"
              required
              aria-invalid={!!errors.programId}
              {...register('programId', { onChange: changeProgram })}
            >
              <option value="">Choose program</option>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Course" error={errors.courseId?.message}>
            <select
              className="control"
              required
              disabled={!degree}
              aria-invalid={!!errors.courseId}
              {...register('courseId')}
            >
              <option value="">{degree ? 'Choose course' : 'Choose a program first'}</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title}
                </option>
              ))}
            </select>
            {degree && !courses.length && (
              <span className="text-xs text-muted">No active courses in this department.</span>
            )}
          </Field>
        </>
      )}
      {!published && (
        <Field label="Teacher" error={errors.teacherId?.message}>
          <select
            className="control"
            required
            aria-invalid={!!errors.teacherId}
            {...register('teacherId')}
          >
            <option value="">Choose teacher</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.fullName}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="flex flex-wrap gap-3 [&>label]:min-w-24 [&>label]:flex-1">
        {!row && (
          <Field label="Semester" error={errors.semesterNo?.message}>
            <select
              className="control"
              required
              disabled={!degree}
              aria-invalid={!!errors.semesterNo}
              {...register('semesterNo', { valueAsNumber: true })}
            >
              {Array.from({ length: degree?.totalSemesters ?? 1 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </Field>
        )}
        {!published && (
          <Field label="Section" error={errors.section?.message}>
            <input
              required
              className="control uppercase"
              aria-invalid={!!errors.section}
              {...register('section')}
            />
          </Field>
        )}
        <Field label="Capacity" error={errors.capacity?.message}>
          <input
            className="control"
            required
            type="number"
            min={row?.occupied || 1}
            aria-invalid={!!errors.capacity}
            {...register('capacity', { valueAsNumber: true })}
          />
        </Field>
      </div>
    </Editor>
  );
}
