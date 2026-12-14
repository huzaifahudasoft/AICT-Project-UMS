'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  UserRound,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useForm, type UseFormRegisterReturn } from 'react-hook-form';
import { z } from 'zod';
import { Dialog } from '@/components/ui/dialog';
import { applyPreference } from '@/components/ui/theme-picker';
import { api, messageOf, RequestError, signOut, single } from '@/lib/auth/client';
import { changePassword, sessionData, signIn } from '@/modules/auth/dto';
import { destination } from '@/modules/auth/policy';

type FieldProps = {
  label: string;
  field: UseFormRegisterReturn;
  error: string | undefined;
  placeholder: string;
  purpose: 'username' | 'current-password' | 'new-password';
  children?: ReactNode;
};
function Field({ label, field, error, purpose, placeholder, children }: FieldProps) {
  const [reveal, setReveal] = useState(false);
  const secret = purpose !== 'username';
  const Icon = secret ? LockKeyhole : UserRound;
  const Toggle = reveal ? EyeOff : Eye;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-1 text-sm font-semibold">
        <label htmlFor={field.name}>{label}</label>
        {children}
      </div>
      <div className="relative flex items-center">
        <Icon
          className="pointer-events-none absolute left-4 text-muted"
          aria-hidden="true"
          size={19}
          strokeWidth={1.8}
        />
        <input
          {...field}
          id={field.name}
          className="control h-[52px] pr-12 pl-12 sm:text-base"
          placeholder={placeholder}
          type={secret && !reveal ? 'password' : 'text'}
          autoComplete={purpose}
          autoCapitalize="none"
          spellCheck={false}
          required
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${field.name}-error` : undefined}
        />
        {secret && (
          <button
            type="button"
            aria-label={`${reveal ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
            className="icon-button absolute right-1"
            onClick={() => {
              setReveal(!reveal);
            }}
          >
            <Toggle size={19} strokeWidth={1.8} />
          </button>
        )}
      </div>
      {error && (
        <p id={`${field.name}-error`} role="alert" className="mt-1.5 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
function Submit({ busy, label }: { busy: boolean; label: string }) {
  return (
    <button type="submit" disabled={busy} className="primary h-[52px] w-full gap-3 text-base">
      {busy ? (
        <LoaderCircle aria-label="Please wait" className="motion-safe:animate-spin" size={20} />
      ) : (
        <>
          {label}
          <ArrowRight size={19} aria-hidden="true" />
        </>
      )}
    </button>
  );
}

const demos = [
  ['Admin', 'admin'],
  ['Teacher', 'teacher.ali'],
  ['Staff', 'staff.registrar'],
  ['Student', 'student01'],
] as const;

export function LoginForm({
  next,
  demoMode,
  password,
}: {
  next: string;
  demoMode: boolean;
  password: string | undefined;
}) {
  const [help, setHelp] = useState(false);
  const {
    register,
    reset,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(signIn) });
  const submit = handleSubmit(async (body) => {
    try {
      const {
        data: { user },
      } = await api('auth/login', single(sessionData), { method: 'POST', body });
      applyPreference(user.theme);
      const path = destination(user.role, next);
      location.replace(
        user.mustChangePassword ? `/change-password?next=${encodeURIComponent(path)}` : path,
      );
    } catch (error) {
      setError('root', {
        message:
          error instanceof RequestError && error.status === 401
            ? 'The login or password is incorrect. Please try again.'
            : messageOf(error),
      });
    }
  });
  return (
    <>
      <h1 className="text-[32px]/10 font-bold tracking-[-0.035em] md:text-[36px]/11">
        Welcome back
      </h1>
      <p className="mt-2 text-muted">Sign in with your university account.</p>
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          void submit(event);
        }}
        className="mt-8 grid gap-6"
      >
        <Field
          label="Email or roll/employee ID"
          purpose="username"
          field={register('login')}
          placeholder="Enter your email or ID"
          error={errors.login?.message}
        />
        <Field
          label="Password"
          purpose="current-password"
          field={register('password')}
          placeholder="Enter your password"
          error={errors.password?.message}
        >
          <button
            type="button"
            className="text-link -my-3 min-h-11"
            onClick={() => {
              setHelp(true);
            }}
          >
            Forgot password?
          </button>
        </Field>
        {errors.root && (
          <p role="alert" className="feedback">
            {errors.root.message}
          </p>
        )}
        <Submit label="Sign in" busy={isSubmitting} />
      </form>
      {demoMode && password ? (
        <section
          aria-label="Demo Quick Fill"
          className="mt-6 rounded-xl border border-action/20 bg-action/5 p-3 sm:p-4"
        >
          <h2 className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-[13px]">
            <Zap size={15} className="text-action" aria-hidden />
            <strong className="font-semibold">Demo Quick Fill</strong>{' '}
            <span className="text-muted wrap-anywhere">(Password: {password})</span>
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-1.5 min-[350px]:grid-cols-4">
            {demos.map(([role, name]) => (
              <button
                key={role}
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  reset({ login: `${name}@example.test`, password });
                }}
                className="min-h-11 cursor-pointer rounded-full border border-action/25 bg-surface text-xs font-semibold text-action hover:bg-action hover:text-on-action disabled:opacity-60 sm:text-[13px]"
              >
                {role}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <div className="mt-8 flex items-start gap-3 rounded-xl bg-canvas p-4 text-sm/5.5 text-muted">
          <KeyRound size={19} className="mt-0.5 shrink-0 text-action" aria-hidden="true" />
          <p>
            <strong className="font-semibold text-ink">First time signing in?</strong> Use the
            temporary password provided by your university administrator.
          </p>
        </div>
      )}
      {help && (
        <Dialog
          title="Forgot your password?"
          close={() => {
            setHelp(false);
          }}
        >
          <p className="text-muted">
            Contact your university administrator with your roll or employee ID. After verifying
            your identity, they can issue a temporary password.
          </p>
          <p className="mt-3 text-muted">You’ll choose a new password the next time you sign in.</p>
          <div className="dialog-actions">
            <button
              className="primary"
              onClick={() => {
                setHelp(false);
              }}
            >
              Back to sign in
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

const confirmChange = changePassword
  .safeExtend({ confirmPassword: z.string().min(1, 'Confirm your new password.') })
  .refine(({ newPassword, confirmPassword }) => newPassword === confirmPassword, {
    path: ['confirmPassword'],
    error: 'The passwords do not match.',
  });

export function PasswordForm({
  csrfToken,
  forced,
  next,
}: {
  csrfToken: string;
  forced: boolean;
  next: string;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(confirmChange) });
  const auth = { csrfToken };
  const submit = handleSubmit(async ({ currentPassword, newPassword }) => {
    try {
      await api('auth/password', single(sessionData), {
        method: 'POST',
        body: { currentPassword, newPassword },
        auth,
      });
      location.replace(next);
    } catch (error) {
      if (error instanceof RequestError && error.fields.currentPassword)
        setError(
          'currentPassword',
          { message: error.fields.currentPassword },
          { shouldFocus: true },
        );
      else setError('root', { message: messageOf(error) });
    }
  });
  return (
    <>
      <h1 className="text-[28px]/9 font-bold tracking-tight">
        {forced ? 'Set a new password' : 'Change password'}
      </h1>
      <p className="mt-2 text-muted">
        {forced
          ? 'Replace your temporary password before opening your portal.'
          : 'Changing your password signs you out on all other devices.'}
      </p>
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          void submit(event);
        }}
        className="mt-6 grid gap-5"
      >
        <Field
          label={forced ? 'Temporary password' : 'Current password'}
          purpose="current-password"
          placeholder="Enter your current password"
          field={register('currentPassword')}
          error={errors.currentPassword?.message}
        />
        <div>
          <Field
            label="New password"
            purpose="new-password"
            placeholder="Create a new password"
            field={register('newPassword')}
            error={errors.newPassword?.message}
          />
          <p className="mt-2 text-sm text-muted">
            Use 8 or more characters with uppercase and lowercase letters and a number or symbol.
          </p>
        </div>
        <Field
          label="Confirm new password"
          purpose="new-password"
          placeholder="Repeat your new password"
          field={register('confirmPassword')}
          error={errors.confirmPassword?.message}
        />
        {errors.root && (
          <p className="feedback" role="alert">
            {errors.root.message}
          </p>
        )}
        <Submit busy={isSubmitting} label={forced ? 'Save and continue' : 'Change password'} />
      </form>
      {forced ? (
        <button
          className="text-link mt-2 min-h-11"
          disabled={isSubmitting}
          onClick={() => {
            void signOut(auth).catch((error: unknown) => {
              setError('root', { message: messageOf(error) });
            });
          }}
        >
          Sign out
        </button>
      ) : (
        <Link className="text-link mt-2 py-3 text-center" href={next}>
          Cancel
        </Link>
      )}
    </>
  );
}
