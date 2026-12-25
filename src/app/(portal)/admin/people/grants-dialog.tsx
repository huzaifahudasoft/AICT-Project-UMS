'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { Eye, LockKeyhole } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { Avatar, deskRoute, deskTools, useAccount } from '@/components/portal/shell';
import { Dialog } from '@/components/ui/dialog';
import { ErrorState, LoadingSkeleton } from '@/components/ui/feedback';
import { staffGrants } from '@/lib/auth';
import { api, messageOf, RequestError, single } from '@/lib/auth/client';
import { grantRecord, grantsSaved, grantWrite, type GrantRecord } from '@/modules/staff/dto';
import type { DirectoryEntry } from '@/modules/users/dto';
import { Field, FormActions, pageOf, useUnsaved } from '../catalog-ui';

type Props = {
  target: DirectoryEntry;
  department: string;
  close: () => void;
  done: (message: string) => void;
};
const title = 'Manage Grants';
export function GrantsDialog(props: Props) {
  const { user, auth } = useAccount();
  const staffId = props.target.id;
  const { data, error, refetch } = useQuery({
    queryKey: ['staff-grants', user.id, user.role, staffId],
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) =>
      api(`staff/grants?staffId=${staffId}`, pageOf(grantRecord), { auth, signal }),
  });
  if (!data || error)
    return (
      <Dialog title={title} close={props.close} drawer>
        {error ? (
          <ErrorState
            error={error}
            retry={() => {
              void refetch();
            }}
          />
        ) : (
          <LoadingSkeleton list />
        )}
      </Dialog>
    );
  return <GrantForm {...props} current={data.data[0]} />;
}

function GrantForm({
  target,
  department,
  close,
  done,
  current,
}: Props & { current: GrantRecord | undefined }) {
  const { auth } = useAccount();
  const moved = current && current.departmentId !== target.departmentId;
  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { isDirty, isSubmitting, errors },
  } = useForm({
    resolver: zodResolver(grantWrite),
    defaultValues: {
      version: current?.version ?? 0,
      departmentId: target.departmentId ?? '',
      grants: moved ? [] : (current?.grants ?? []),
      reason: '',
    },
  });
  const selected = useWatch({ control, name: 'grants' });
  const requeue =
    moved || (current?.grants.includes('cases.triage') && !selected.includes('cases.triage'));
  useUnsaved(isDirty);
  function dismiss() {
    if (!isDirty || window.confirm('Discard unsaved changes?')) close();
  }
  const save = handleSubmit(async (body) => {
    try {
      const { data } = await api(`staff/${target.id}/grants`, single(grantsSaved), {
        auth,
        method: 'PUT',
        body,
      });
      const n = data.requeuedCount;
      done(
        `${target.fullName}: grants saved. ${String(n)} ${n === 1 ? 'case' : 'cases'} returned to the Admin queue.`,
      );
      close();
    } catch (error) {
      if (error instanceof RequestError && error.fields.reason)
        setError('reason', { message: error.fields.reason });
      setError('root', {
        message:
          error instanceof RequestError && error.status === 412
            ? 'These grants changed. Close and reopen the editor to review the latest version.'
            : messageOf(error),
      });
    }
  });
  return (
    <Dialog title={title} close={dismiss} busy={isSubmitting} drawer>
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          void save(event);
        }}
      >
        <div className="grid gap-4">
          <div className="flex items-center gap-3 wrap-anywhere">
            <Avatar name={target.fullName} />
            <div className="min-w-0">
              <h3 className="font-semibold">{target.fullName}</h3>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
                <LockKeyhole size={14} className="shrink-0" />
                <span>Department: {department}</span>
              </p>
            </div>
          </div>
          {errors.departmentId && (
            <p role="alert" className="feedback">
              Assign a department before granting access.
            </p>
          )}
          <fieldset disabled={isSubmitting}>
            <legend className="mb-2 text-sm font-semibold">Department grants</legend>
            <div className="grid gap-2 min-[350px]:grid-cols-2">
              {staffGrants.map((grant) => (
                <label
                  key={grant}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line px-2 text-[13px] font-medium wrap-anywhere hover:bg-canvas has-checked:border-action has-checked:bg-action/5 sm:px-3 sm:text-sm"
                >
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-action"
                    value={grant}
                    {...register('grants')}
                  />
                  {grant}
                </label>
              ))}
            </div>
            {errors.grants && (
              <p role="alert" className="mt-1 text-sm text-danger">
                {errors.grants.message}
              </p>
            )}
          </fieldset>
          <section
            aria-label="Portal tool preview"
            aria-live="polite"
            className="rounded-xl bg-canvas p-3 sm:p-4"
          >
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Eye size={16} className="text-action" />
              Portal tool preview
            </h3>
            {selected.length ? (
              <ul className="mt-2 grid gap-2 text-sm">
                {staffGrants
                  .filter((grant) => selected.includes(grant))
                  .map((grant) => {
                    const { title, Icon } = deskTools[grant];
                    return (
                      <li
                        key={grant}
                        className="grid gap-x-2 sm:flex sm:items-center sm:justify-between"
                      >
                        <span className="flex items-center gap-2">
                          <Icon size={15} className="text-action" />
                          {title}
                        </span>
                        <code className="text-xs text-muted max-sm:ml-6">{deskRoute(grant)}</code>
                      </li>
                    );
                  })}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted">
                No desk tools. Only the dashboard, profile and addressed messages are available.
              </p>
            )}
          </section>
          <Field label="Audit Reason" error={errors.reason?.message}>
            <textarea
              className="control resize-y"
              required
              rows={2}
              maxLength={500}
              placeholder="Why is this access changing?"
              aria-invalid={!!errors.reason}
              {...register('reason')}
            />
          </Field>
          <p className="text-sm text-muted">
            Saving signs this Staff member out on all devices.
            {requeue && (
              <strong className="mt-1 block text-ink">
                Open assignments will return to the Admin queue.
              </strong>
            )}
          </p>
        </div>
        <FormActions
          submit="Save grants"
          busy={isSubmitting}
          close={dismiss}
          error={errors.root?.message}
        />
      </form>
    </Dialog>
  );
}
