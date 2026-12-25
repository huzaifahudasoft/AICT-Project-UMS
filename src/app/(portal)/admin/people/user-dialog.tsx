'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Check, CircleOff, Copy, KeyRound, MonitorOff, ShieldCheck, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { useAccount } from '@/components/portal/shell';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { roles, type Role } from '@/lib/auth';
import { api, leave, messageOf, RequestError, single } from '@/lib/auth/client';
import { roleLabels } from '@/modules/auth/policy';
import {
  createUser,
  directoryEntry,
  provisioned,
  type DirectoryEntry,
  type DirectoryOptions,
} from '@/modules/users/dto';
import { GrantsDialog } from './grants-dialog';

const actions = {
  suspend: {
    title: 'Suspend user',
    Icon: CircleOff,
    description:
      'This signs the user out everywhere and prevents sign-in until an administrator reactivates the account.',
  },
  activate: {
    title: 'Reactivate user',
    Icon: UserCheck,
    description: 'This restores sign-in access with the existing password and account permissions.',
  },
  reset: {
    title: 'Reset password',
    Icon: KeyRound,
    description:
      'This replaces the current password, signs the user out everywhere and issues a temporary password.',
  },
  revoke: {
    title: 'Revoke sessions',
    Icon: MonitorOff,
    description:
      'This signs the user out on all devices. They can sign back in with their current password.',
  },
};
type Action = keyof typeof actions;
type Props = {
  target: DirectoryEntry | 'new';
  initialRole: Role;
  initialProgram: string;
  options: DirectoryOptions;
  close: () => void;
  done: (message: string) => void;
};
const revoked = single(z.object({ revokedCount: z.number() }));
const inputFields = ['fullName', 'email', 'rollOrEmpId'] as const;
const labels = { fullName: 'Full name', email: 'Email', rollOrEmpId: 'Roll / employee ID' };
const optionalId = (value: string) => value || undefined;

export function UserDialog({ target, initialRole, initialProgram, options, close, done }: Props) {
  const { auth, user } = useAccount();
  const [managing, setManaging] = useState(false);
  const [action, setAction] = useState<Action>();
  const [issued, setIssued] = useState<{ name: string; password: string }>();
  const [pending, setPending] = useState(false);
  const {
    control,
    register,
    resetField,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(createUser),
    shouldUnregister: true,
    defaultValues: { role: initialRole, ...(initialProgram && { programId: initialProgram }) },
  });
  const [role, programId] = useWatch({ control, name: ['role', 'programId'] });
  const program = options.programs.find((p) => p.id === programId);
  const busy = isSubmitting || pending;
  const title = issued
    ? 'Temporary password'
    : target === 'new'
      ? 'Create user'
      : action
        ? actions[action].title
        : 'Account actions';
  function showAccess(data: z.infer<typeof provisioned>) {
    if (data.temporaryPassword)
      setIssued({ name: data.user.fullName, password: data.temporaryPassword });
    else close();
    done(`${data.user.fullName}: ${target === 'new' ? 'account created' : 'password reset'}.`);
  }
  const create = handleSubmit(async (body) => {
    try {
      const { data } = await api('users', single(provisioned), { method: 'POST', body, auth });
      showAccess(data);
    } catch (error) {
      if (error instanceof RequestError) {
        for (const key of [...inputFields, 'departmentId', 'programId', 'semesterNo'] as const) {
          const message = error.fields[key];
          if (message) setError(key, { message });
        }
      }
      setError('root', { message: messageOf(error) });
    }
  });
  async function confirm() {
    if (!action || target === 'new') return;
    setPending(true);
    const path = `users/${target.id}`;
    try {
      if (action === 'reset') {
        const { data } = await api(`${path}/reset-password`, single(provisioned), {
          method: 'POST',
          body: {},
          auth,
        });
        showAccess(data);
        return;
      }
      if (action === 'revoke') {
        const { data } = await api(`${path}/revoke-sessions`, revoked, { method: 'POST', auth });
        done(
          `${target.fullName}: ${String(data.revokedCount)} ${data.revokedCount === 1 ? 'session' : 'sessions'} revoked.`,
        );
      } else {
        const status = action === 'suspend' ? 'SUSPENDED' : 'ACTIVE';
        await api(path, single(directoryEntry), {
          method: 'PATCH',
          body: { status },
          auth,
          version: target.version,
        });
        done(`${target.fullName} was ${action === 'suspend' ? 'suspended' : 'reactivated'}.`);
      }
      if (user.id === target.id) leave(auth);
      close();
    } catch (error) {
      if (error instanceof RequestError && error.status === 412)
        void auth.cache?.invalidateQueries({ queryKey: ['users'] });
      setError('root', { message: messageOf(error) });
    } finally {
      setPending(false);
    }
  }
  const cancel = (
    <button type="button" className="secondary" onClick={close} disabled={busy}>
      Cancel
    </button>
  );
  const failure = errors.root && (
    <p role="alert" className="feedback mt-4">
      {errors.root.message}
    </p>
  );
  if (managing && target !== 'new' && target.role === 'STAFF')
    return (
      <GrantsDialog
        target={target}
        department={
          options.departments.find((d) => d.id === target.departmentId)?.name ?? 'Unassigned'
        }
        done={done}
        close={close}
      />
    );
  if (action && target !== 'new' && !issued)
    return (
      <ConfirmDialog
        title={title}
        close={close}
        busy={busy}
        danger={action === 'suspend'}
        confirm={() => {
          void confirm();
        }}
      >
        <h3 className="font-semibold wrap-anywhere">{target.fullName}</h3>
        <p className="mb-5 text-sm text-muted wrap-anywhere">{target.email}</p>
        <p className="text-muted">{actions[action].description}</p>
        {failure}
      </ConfirmDialog>
    );
  return (
    <Dialog title={title} close={close} busy={busy} drawer={target !== 'new' && !issued}>
      {issued ? (
        <Temporary {...issued} close={close} />
      ) : target === 'new' ? (
        <form
          method="post"
          onSubmit={(event) => {
            void create(event);
          }}
          noValidate
        >
          <div className="grid gap-3 md:grid-cols-2 md:gap-4">
            {inputFields.map((name) => (
              <label
                key={name}
                className={`field ${name !== 'rollOrEmpId' ? 'md:col-span-2' : ''}`}
              >
                {labels[name]}
                <input
                  className="control"
                  type={name === 'email' ? 'email' : 'text'}
                  autoComplete="off"
                  required
                  aria-invalid={!!errors[name]}
                  {...register(name)}
                />
                {errors[name] && (
                  <span className="text-danger" role="alert">
                    {errors[name].message}
                  </span>
                )}
              </label>
            ))}
            <label className="field self-start">
              Role
              <select className="control" {...register('role')}>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {roleLabels[r]}
                  </option>
                ))}
              </select>
            </label>
            {role === 'STUDENT' ? (
              <>
                <label className="field">
                  Program
                  <select
                    className="control"
                    required
                    aria-invalid={!!errors.programId}
                    {...register('programId', {
                      setValueAs: optionalId,
                      onChange: () => {
                        resetField('semesterNo');
                      },
                    })}
                  >
                    <option value="">Choose program</option>
                    {options.programs.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  {errors.programId && (
                    <span className="text-danger" role="alert">
                      {errors.programId.message}
                    </span>
                  )}
                </label>
                <label className="field self-start">
                  Semester
                  <select
                    className="control"
                    required
                    disabled={!program}
                    aria-invalid={!!errors.semesterNo}
                    {...register('semesterNo', {
                      setValueAs: (value: string) => (value ? Number(value) : undefined),
                    })}
                  >
                    <option value="">Choose semester</option>
                    {Array.from({ length: program?.totalSemesters ?? 0 }, (_, i) => (
                      <option key={i + 1}>{i + 1}</option>
                    ))}
                  </select>
                  {errors.semesterNo && (
                    <span className="text-danger" role="alert">
                      {errors.semesterNo.message}
                    </span>
                  )}
                </label>
              </>
            ) : (
              <label className="field md:col-span-2">
                Department{role !== 'STAFF' && ' (optional)'}
                <select
                  className="control"
                  required={role === 'STAFF'}
                  aria-invalid={!!errors.departmentId}
                  {...register('departmentId', { setValueAs: optionalId })}
                >
                  <option value="">Choose department</option>
                  {options.departments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </select>
                {errors.departmentId && (
                  <span className="text-danger" role="alert">
                    {errors.departmentId.message}
                  </span>
                )}
              </label>
            )}
          </div>
          <p className="mt-4 rounded-lg bg-canvas p-3 text-sm text-muted">
            The role can’t be changed later. The temporary password is shown only once.
          </p>
          {failure}
          <div className="dialog-actions">
            {cancel}
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Creating…' : 'Create user'}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="mb-5 wrap-anywhere">
            <h3 className="font-semibold">{target.fullName}</h3>
            <p className="text-sm text-muted">{target.email}</p>
            <p className="mt-1 text-sm text-muted">
              {roleLabels[target.role]} · {target.rollOrEmpId}
            </p>
            <p className="mt-1 text-sm text-muted">
              {options.departments.find((d) => d.id === target.departmentId)?.name}
            </p>
            {target.programId && (
              <p className="mt-1 text-sm text-muted">
                {options.programs.find((p) => p.id === target.programId)?.name} · Semester{' '}
                {target.semesterNo}
              </p>
            )}
          </div>
          <div className="grid gap-2">
            {target.role === 'STAFF' && (
              <button
                type="button"
                className="secondary justify-start text-action"
                onClick={() => {
                  setManaging(true);
                }}
              >
                <ShieldCheck size={18} /> Manage Grants
              </button>
            )}
            {(
              ['reset', 'revoke', target.status === 'ACTIVE' ? 'suspend' : 'activate'] as const
            ).map((key) => {
              if (key === 'reset' && user.id === target.id) return null;
              const { Icon, title } = actions[key];
              return (
                <button
                  key={key}
                  type="button"
                  className={`secondary justify-start ${key === 'suspend' ? 'text-danger' : ''}`}
                  onClick={() => {
                    setAction(key);
                  }}
                >
                  <Icon size={18} />
                  {title}
                </button>
              );
            })}
          </div>
        </>
      )}
    </Dialog>
  );
}

function Temporary({
  name,
  password,
  close,
}: {
  name: string;
  password: string;
  close: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  return (
    <>
      <p className="text-muted wrap-anywhere">
        Share this password privately with <strong className="text-ink">{name}</strong>. It won’t be
        shown again. They’ll need to replace it at next sign-in.
      </p>
      <div className="mt-5 flex items-center gap-2 rounded-lg bg-canvas p-3">
        <code className="flex-1 text-sm break-all select-all">{password}</code>
        <button
          className="icon-button"
          type="button"
          aria-label={copied ? 'Copied' : 'Copy temporary password'}
          onClick={() => {
            void copy();
          }}
        >
          {copied ? <Check size={19} /> : <Copy size={19} />}
        </button>
      </div>
      {failed && (
        <p role="alert" className="mt-2 text-sm text-danger">
          Select the password and copy it manually.
        </p>
      )}
      <div className="dialog-actions">
        <button className="primary" onClick={close}>
          Done
        </button>
      </div>
    </>
  );
}
