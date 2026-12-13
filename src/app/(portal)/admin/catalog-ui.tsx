'use client';

import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { z } from 'zod';
import { useAccount } from '@/components/portal/shell';
import { api } from '@/lib/auth/client';

export const pageOf = <T,>(row: z.ZodType<T>) =>
  z.object({
    data: row.array(),
    meta: z.object({
      page: z.int().positive(),
      pageSize: z.int().positive(),
      total: z.int().nonnegative(),
    }),
  });

export function useOptions<T>(resource: string, row: z.ZodType<T>, enabled = true) {
  const { user, auth } = useAccount();
  return useQuery({
    queryKey: ['catalog', user.id, user.role, resource, 'options'],
    enabled,
    queryFn: async ({ signal }) => {
      const items: T[] = [];
      const schema = pageOf(row);
      const endpoint = resource + (resource.includes('?') ? '&' : '?');
      for (let page = 1; ; page++) {
        const { data, meta } = await api(`${endpoint}pageSize=100&page=${String(page)}`, schema, {
          auth,
          signal,
        });
        items.push(...data);
        if (meta.page * meta.pageSize >= meta.total) return items;
      }
    },
  });
}

export function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <label className="field self-start">
      {label}
      {children}
      {error && (
        <span className="text-xs text-danger" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}
export function Saved({ message, dismiss }: { message: string; dismiss?: () => void }) {
  if (!message) return null;
  return (
    <div
      role="status"
      className="mb-4 flex min-h-11 items-center gap-2 rounded-lg bg-action/10 px-3 text-sm font-medium text-action print:hidden"
    >
      <CheckCircle2 size={17} className="shrink-0" />
      <span className="flex-1 wrap-anywhere">{message}</span>
      {dismiss && (
        <button className="icon-button" aria-label="Dismiss" type="button" onClick={dismiss}>
          <X size={17} />
        </button>
      )}
    </div>
  );
}
export function FormActions({
  submit,
  close,
  busy,
  error,
}: {
  submit: string;
  close: () => void;
  busy: boolean;
  error?: string | undefined;
}) {
  return (
    <>
      {error && (
        <p className="feedback mt-4" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="secondary" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Saving…' : submit}
        </button>
      </div>
    </>
  );
}
export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    function navigate(event: MouseEvent) {
      if (
        event.target instanceof Element &&
        event.target.closest('a[href]') &&
        !event.ctrlKey &&
        !event.metaKey &&
        !window.confirm('Discard unsaved changes?')
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', navigate, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', navigate, true);
    };
  }, [dirty]);
}
