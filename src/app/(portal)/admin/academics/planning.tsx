'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, FilePenLine, LockKeyhole, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';
import type { z } from 'zod';
import { useAccount } from '@/components/portal/shell';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { StatusBadge } from '@/components/ui/feedback';
import { api, messageOf, RequestError } from '@/lib/auth/client';
import { planningQuery, type TermSearch, type OfferingSearch } from '@/modules/terms/dto';
import { FormActions, pageOf, Saved, useUnsaved } from '../catalog-ui';
import { Sections } from './workspace';

export function State({ value }: { value: string }) {
  const label = value.charAt(0) + value.slice(1).toLowerCase();
  if (value === 'ACTIVE' || value === 'PUBLISHED' || value === 'OPEN')
    return <StatusBadge tone="good">{label}</StatusBadge>;
  const icon = value === 'DRAFT' ? FilePenLine : value === 'UPCOMING' ? CalendarClock : LockKeyhole;
  return <StatusBadge icon={icon}>{label}</StatusBadge>;
}

export function usePlanning<T extends { id: string }, Q extends TermSearch | OfferingSearch>(
  tab: 'terms' | 'offerings',
  row: z.ZodType<T>,
  initial: Q,
  defaults: Q,
  close: () => void,
  options: { isLoading: boolean; error: unknown }[],
) {
  const { user, auth } = useAccount();
  const router = useRouter();
  const cache = useQueryClient();
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState(initial);
  const update = useCallback((patch: Partial<Q>) => {
    setQuery((prev) => ({ ...prev, page: 1, ...patch }));
  }, []);
  useEffect(() => {
    window.history.replaceState(null, '', `/admin/academics${planningQuery(query, tab)}`);
  }, [query, tab]);
  const list = useQuery({
    queryKey: ['catalog', user.id, user.role, tab, query],
    queryFn: ({ signal }) => api(`${tab}${planningQuery(query)}`, pageOf(row), { auth, signal }),
  });
  const sources = [list, ...options];
  const loading = sources.some((q) => q.isLoading);
  const error = sources.find((q) => q.error)?.error;
  function retry() {
    void cache.invalidateQueries({ queryKey: ['catalog'] });
  }
  function saved(message: string) {
    close();
    setNotice(message);
    retry();
    for (const key of ['dashboard', 'users']) void cache.invalidateQueries({ queryKey: [key] });
    router.refresh();
  }
  const singular = tab === 'terms' ? 'term' : 'offering';
  return {
    query,
    update,
    actions: { close, saved, retry },
    notice: (
      <Saved
        message={notice}
        dismiss={() => {
          setNotice('');
        }}
      />
    ),
    table: {
      heading: 'Academics',
      singular,
      query,
      update,
      clear: () => {
        setQuery(defaults);
      },
      breadcrumbs: [{ label: 'Admin portal', href: '/admin' }],
      sections: <Sections current={tab} />,
      loading,
      error,
      retry,
      rows: list.data?.data ?? [],
      total: list.data?.meta.total ?? 0,
    },
    create: (open: () => void) => (
      <button type="button" className="primary" disabled={loading || !!error} onClick={open}>
        <Plus size={18} />
        <span>
          Create <span className="max-md:sr-only">draft {singular}</span>
        </span>
      </button>
    ),
  };
}

export type Actions = { close: () => void; saved: (message: string) => void; retry: () => void };
export function Editor<T extends FieldValues>({
  title,
  submit,
  form,
  actions,
  save,
  children,
}: {
  title: string;
  submit: string;
  form: UseFormReturn<T>;
  actions: Actions;
  save: (data: T) => Promise<string>;
  children: ReactNode;
}) {
  const {
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = form;
  useUnsaved(isDirty);
  function dismiss() {
    if (!isDirty || window.confirm('Discard unsaved changes?')) actions.close();
  }
  const send = handleSubmit(async (values) => {
    try {
      actions.saved(await save(values));
    } catch (error) {
      if (error instanceof RequestError) {
        if (error.status === 412) actions.retry();
        for (const [key, message] of Object.entries(error.fields))
          setError(key as Path<T>, { message });
      }
      setError('root', { message: messageOf(error) });
    }
  });
  return (
    <Dialog title={title} close={dismiss} busy={isSubmitting}>
      <form
        method="post"
        noValidate
        onSubmit={(e) => {
          void send(e);
        }}
      >
        <div className="grid min-w-0 gap-4">{children}</div>
        <FormActions
          submit={submit}
          busy={isSubmitting}
          close={dismiss}
          error={errors.root?.message}
        />
      </form>
    </Dialog>
  );
}

export function Confirm({
  title,
  actions,
  send,
  children,
  danger = false,
}: {
  title: string;
  actions: Actions;
  send: () => Promise<string>;
  children: ReactNode;
  danger?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [counts, setCounts] = useState<Record<string, number>>({});
  async function confirm() {
    setBusy(true);
    try {
      actions.saved(await send());
    } catch (error) {
      actions.retry();
      setError(messageOf(error));
      setCounts(error instanceof RequestError ? (error.dependentCounts ?? {}) : {});
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog
      title={title}
      danger={danger}
      busy={busy}
      close={actions.close}
      confirm={() => {
        void confirm();
      }}
    >
      <div className="text-sm wrap-anywhere">{children}</div>
      {Object.keys(counts).length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
          {Object.entries(counts).map(([key, value]) => (
            <div key={key}>
              <dt>{key.replace(/([A-Z])/g, ' $1')}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {error && (
        <p role="alert" className="feedback mt-4 wrap-anywhere">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
