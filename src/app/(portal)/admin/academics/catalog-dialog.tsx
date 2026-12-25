'use client';

import { Archive, ArrowRight, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useAccount } from '@/components/portal/shell';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { StatusBadge } from '@/components/ui/feedback';
import { RecordPage } from '@/components/ui/record-page';
import { api, messageOf, RequestError, single } from '@/lib/auth/client';
import {
  adminRecord,
  courseCreate,
  departmentCreate,
  dependentCounts,
  programCreate,
  roomCreate,
  type CatalogRow,
  type Counts,
  type Department,
  type Resource,
} from '@/modules/catalog/dto';
import { Field, FormActions, useUnsaved } from '../catalog-ui';

const schemas = {
  departments: departmentCreate,
  programs: programCreate,
  rooms: roomCreate,
  courses: courseCreate,
};
const names = [
  'code',
  'name',
  'departmentId',
  'totalSemesters',
  'building',
  'capacity',
  'title',
  'creditHours',
] as const;
type Values = Partial<Record<(typeof names)[number], string | number>>;
type Props = {
  resource: Resource;
  target: CatalogRow | 'new';
  departments: Department[];
  departmentId: string;
  close: () => void;
  saved: (message: string) => void;
  refresh: () => void;
};
const response = single(adminRecord);

export function Status({ status }: { status: CatalogRow['status'] }) {
  return status === 'ACTIVE' ? (
    <StatusBadge tone="good">Active</StatusBadge>
  ) : (
    <StatusBadge icon={Archive}>Archived</StatusBadge>
  );
}
function Dependencies({ counts }: { counts: Counts }) {
  return (
    <dl className="grid grid-cols-2 gap-4 rounded-lg bg-canvas p-4 text-sm text-muted">
      <div className="flex flex-col justify-between">
        <dt>Draft or published offerings</dt>
        <dd className="mt-1 text-xl font-semibold text-ink">{counts.offerings}</dd>
      </div>
      <div className="flex flex-col justify-between">
        <dt>Active enrollments</dt>
        <dd className="mt-1 text-xl font-semibold text-ink">{counts.enrollments}</dd>
      </div>
    </dl>
  );
}
function Editor({ target, resource, departmentId, departments, saved, refresh, close }: Props) {
  const { auth } = useAccount();
  const row = target === 'new' ? null : target;
  const title = `${row ? 'Edit' : 'Create'} ${resource.slice(0, -1)}`;
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<Values>({
    shouldUnregister: true,
    defaultValues: row ?? { departmentId, code: '' },
  });
  const isDirty = Object.keys(dirtyFields).length > 0;
  useUnsaved(isDirty);
  const dismiss = () => {
    if (!isDirty || window.confirm('Discard unsaved changes?')) close();
  };
  const submit = handleSubmit(async (values) => {
    const parsed = schemas[resource].safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = names.find((name) => name === issue.path[0]);
        setError(key ?? 'root', { message: issue.message });
      }
      return;
    }
    const patch = !!row && resource === 'courses';
    try {
      const { data } = await api(patch ? `courses/${row.id}` : resource, response, {
        method: patch ? 'PATCH' : 'POST',
        auth,
        ...(row && { version: row.version }),
        body: row && resource === 'rooms' ? { ...parsed.data, id: row.id } : parsed.data,
      });
      saved(`${data.code} was ${row ? 'updated' : 'created'}.`);
    } catch (error) {
      if (error instanceof RequestError) {
        if (error.status === 412) refresh();
        for (const name of names) {
          const message = error.fields[name];
          if (message) setError(name, { message });
        }
      }
      setError('root', { message: messageOf(error) });
    }
  });
  function input(
    name: Exclude<(typeof names)[number], 'departmentId'>,
    label: string,
    max?: number,
  ) {
    const numeric = ['capacity', 'creditHours', 'totalSemesters'].includes(name);
    return (
      <Field label={label} error={errors[name]?.message}>
        <input
          className={`control ${name === 'code' ? 'uppercase' : ''}`}
          type={numeric ? 'number' : 'text'}
          min={numeric ? 1 : undefined}
          max={max}
          required
          aria-invalid={!!errors[name]}
          autoComplete="off"
          {...register(name, { valueAsNumber: numeric })}
        />
      </Field>
    );
  }
  const active = departments.filter((d) => d.status === 'ACTIVE');
  return (
    <Dialog title={title} close={dismiss} busy={isSubmitting}>
      <form
        noValidate
        method="post"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <div className="grid gap-4">
          {input('code', 'Code')}
          {resource === 'departments' && input('name', 'Department name')}
          {resource === 'programs' && input('name', 'Program name')}
          {resource === 'courses' && input('title', 'Course title')}
          {(resource === 'programs' || resource === 'courses') && (
            <>
              <Field label="Department" error={errors.departmentId?.message}>
                <select
                  className="control"
                  required
                  aria-invalid={!!errors.departmentId}
                  {...register('departmentId')}
                >
                  <option value="">Choose department</option>
                  {active.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>
              {!active.length && (
                <p className="text-sm text-muted">Create an active department first.</p>
              )}
            </>
          )}
          {resource === 'programs' && input('totalSemesters', 'Total semesters', 16)}
          {resource === 'courses' && input('creditHours', 'Credit hours', 12)}
          {resource === 'rooms' && (
            <>
              {input('building', 'Building')}
              {input('capacity', 'Capacity')}
            </>
          )}
        </div>
        <FormActions
          busy={isSubmitting}
          submit={row ? 'Save changes' : title}
          close={dismiss}
          error={errors.root?.message}
        />
      </form>
    </Dialog>
  );
}

export function CatalogDialog(props: Props) {
  const { target, departments, saved, close, refresh } = props;
  const { auth } = useAccount();
  const [action, setAction] = useState<'edit' | 'archive'>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  if (target === 'new' || action === 'edit' || 'capacity' in target) return <Editor {...props} />;
  const dept =
    'departmentId' in target ? departments.find((d) => d.id === target.departmentId) : null;
  async function archive() {
    if (target === 'new') return;
    setBusy(true);
    try {
      await api(`courses/${target.id}`, response, {
        method: 'PATCH',
        auth,
        version: target.version,
        body: { status: 'ARCHIVED' },
      });
      saved(`${target.code} was archived.`);
    } catch (error) {
      refresh();
      setFailure(error);
    } finally {
      setBusy(false);
    }
  }
  if (action === 'archive' && 'creditHours' in target) {
    const counts =
      failure instanceof RequestError
        ? dependentCounts.safeParse(failure.dependentCounts).data
        : undefined;
    return (
      <ConfirmDialog
        title="Archive course"
        danger
        busy={busy}
        close={close}
        confirm={() => {
          void archive();
        }}
      >
        <h3 className="mb-4 font-semibold wrap-anywhere">
          {target.code} · {target.title}
        </h3>
        <Dependencies counts={counts ?? target.dependentCounts} />
        {failure ? (
          <p role="alert" className="feedback mt-4">
            {messageOf(failure)}
          </p>
        ) : (
          <p className="mt-4 text-sm text-muted">
            {target.dependentCounts.offerings
              ? 'Archiving is blocked until all draft and published offerings are archived.'
              : 'This course will no longer be available for new offerings. Historical records are kept.'}
          </p>
        )}
      </ConfirmDialog>
    );
  }
  return (
    <Dialog
      title={
        'title' in target
          ? 'Course details'
          : 'totalSemesters' in target
            ? 'Program details'
            : 'Department details'
      }
      close={close}
      drawer
    >
      <RecordPage
        title={'title' in target ? target.title : target.name}
        subtitle={target.code}
        status={<Status status={target.status} />}
        overview={
          <div className="grid gap-4 text-sm">
            {dept && (
              <p>
                {dept.name} ·{' '}
                {'totalSemesters' in target
                  ? `${String(target.totalSemesters)} semesters`
                  : 'creditHours' in target && `${String(target.creditHours)} credits`}
              </p>
            )}
            {'creditHours' in target ? (
              <>
                <Dependencies counts={target.dependentCounts} />
                {target.status === 'ACTIVE' && (
                  <div className="flex flex-wrap gap-3">
                    <button
                      className="secondary"
                      onClick={() => {
                        setAction('edit');
                      }}
                    >
                      <Pencil size={16} />
                      Edit course
                    </button>
                    <button
                      className="secondary text-danger"
                      onClick={() => {
                        setAction('archive');
                      }}
                    >
                      <Archive size={16} />
                      Archive course
                    </button>
                  </div>
                )}
              </>
            ) : 'totalSemesters' in target ? (
              target.status === 'ACTIVE' && (
                <Link
                  href={`/admin/people?role=STUDENT&create=1&programId=${target.id}`}
                  className="secondary"
                >
                  Create student account <ArrowRight size={16} />
                </Link>
              )
            ) : (
              <Link
                href={`/admin/academics?tab=programs&departmentId=${target.id}`}
                className="secondary"
              >
                View programs
                <ArrowRight size={16} />
              </Link>
            )}
          </div>
        }
      />
    </Dialog>
  );
}
