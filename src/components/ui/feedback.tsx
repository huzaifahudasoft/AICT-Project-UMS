import {
  CheckCircle2,
  CircleAlert,
  Inbox,
  Info,
  LockKeyhole,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { messageOf, RequestError } from '@/lib/auth/client';

const tones = {
  good: ['bg-action/10 text-action', CheckCircle2],
  danger: ['bg-danger/10 text-danger', CircleAlert],
  neutral: ['bg-canvas text-muted', Info],
} as const;

export function StatusBadge({
  children,
  tone = 'neutral',
  icon,
}: {
  children: ReactNode;
  tone?: keyof typeof tones;
  icon?: LucideIcon;
}) {
  const [color, Default] = tones[tone];
  const Icon = icon ?? Default;
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${color}`}
    >
      <Icon aria-hidden size={14} className="shrink-0" />
      {children}
    </span>
  );
}

export function EmptyState({
  title,
  children,
  icon: Icon = Inbox,
  action,
}: {
  title: string;
  children: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
}) {
  return (
    <div className="grid justify-items-center gap-2 p-6 text-center">
      <Icon size={24} className="mb-1 text-muted" aria-hidden />
      <h3 className="font-semibold">{title}</h3>
      <p className="max-w-md text-sm text-muted">{children}</p>
      {action}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry: () => void }) {
  const denied = error instanceof RequestError && error.status === 403;
  return (
    <div role="alert" className="panel">
      <EmptyState
        icon={denied ? LockKeyhole : CircleAlert}
        title={denied ? 'Access denied' : 'Could not load this view'}
        action={
          <button type="button" className="secondary mt-2" onClick={retry}>
            <RefreshCw size={16} />
            Try again
          </button>
        }
      >
        {denied
          ? 'Only authorized accounts can view these records. Contact your Admin if your access has changed.'
          : messageOf(error)}
      </EmptyState>
    </div>
  );
}

export function LoadingSkeleton({ list = false }: { list?: boolean }) {
  return (
    <div role="status" className={list ? 'grid gap-4 p-5' : 'workspace'}>
      <span className="sr-only">Loading {list ? 'records' : 'dashboard'}…</span>
      {[1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className={`motion-safe:animate-pulse ${list ? 'h-11 rounded-lg bg-canvas' : 'kpi h-40'}`}
        />
      ))}
      {!list && <div className="panel col-span-full h-72 motion-safe:animate-pulse" />}
    </div>
  );
}
