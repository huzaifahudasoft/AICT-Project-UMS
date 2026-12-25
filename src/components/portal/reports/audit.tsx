'use client';
import { useQuery } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { z } from 'zod';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { api } from '@/lib/auth/client';
import { useAccount } from '../shell';
import { timeZoneLabel, useTimeZone } from '@/lib/time/context';
const rowSchema = z.object({
  id: z.string(),
  actorId: z.string().nullable(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  requestId: z.string(),
  reason: z.string().nullable(),
  sanitizedDiff: z.unknown(),
  createdAt: z.string(),
});
const response = z.object({
  data: rowSchema.array(),
  meta: z.object({ total: z.number(), page: z.number(), pageSize: z.number() }),
});
type Row = z.infer<typeof rowSchema>;
const formatDate = (s: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(s));
export function AuditView() {
  const { user, auth } = useAccount();
  const timeZone = useTimeZone();
  const [fields, setFields] = useState({
    actorId: '',
    action: '',
    entityType: '',
    entityId: '',
    from: '',
    to: '',
  });
  const [filters, setFilters] = useState(fields);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Row | null>(null);
  const params = new URLSearchParams({ page: String(page), pageSize: '20' });
  for (const [key, value] of Object.entries(filters))
    if (value.trim()) params.set(key, value.trim());
  const query = useQuery({
    queryKey: ['audit', user.id, params.toString()],
    queryFn: ({ signal }) => api(`audit?${params.toString()}`, response, { auth, signal }),
  });
  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setFilters(fields);
  }
  return (
    <div className="min-w-0 space-y-5">
      <div>
        <h1 className="heading">Audit logs</h1>
        <p className="text-muted">Read-only record of administrative and system actions.</p>
      </div>
      <form
        onSubmit={submit}
        className="panel grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3"
        aria-label="Audit filters"
      >
        {(
          [
            ['actorId', 'Actor ID'],
            ['action', 'Action'],
            ['entityType', 'Entity type'],
            ['entityId', 'Entity ID'],
            ['from', `From (${timeZoneLabel(timeZone)})`],
            ['to', `To (${timeZoneLabel(timeZone)})`],
          ] as const
        ).map(([key, name]) => (
          <label key={key}>
            {name}
            <input
              className="control"
              type={key === 'from' || key === 'to' ? 'date' : 'text'}
              value={fields[key]}
              onChange={(e) => {
                setFields({ ...fields, [key]: e.target.value });
              }}
            />
          </label>
        ))}
        <div className="flex flex-wrap items-end gap-2">
          <button className="primary">Apply filters</button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const cleared = {
                actorId: '',
                action: '',
                entityType: '',
                entityId: '',
                from: '',
                to: '',
              };
              setFields(cleared);
              setFilters(cleared);
              setPage(1);
            }}
          >
            Clear
          </button>
        </div>
      </form>
      {query.isPending ? (
        <LoadingSkeleton list />
      ) : query.error ? (
        <ErrorState
          error={query.error}
          retry={() => {
            void query.refetch();
          }}
        />
      ) : !query.data.data.length ? (
        <div className="panel">
          <EmptyState title="No audit entries">No events match your filters.</EmptyState>
        </div>
      ) : (
        <>
          <div className="grid gap-4">
            {query.data.data.map((row) => (
              <article className="panel min-w-0 space-y-3 p-6" key={row.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge>{row.action}</StatusBadge>
                  <span className="text-sm text-muted">{formatDate(row.createdAt, timeZone)}</span>
                </div>
                <p className="text-sm wrap-anywhere">
                  Actor: {row.actorId ?? 'System'} · {row.entityType} · {row.entityId}
                </p>
                <button
                  className="secondary"
                  onClick={() => {
                    setSelected(row);
                  }}
                >
                  View details
                </button>
              </article>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              className="secondary"
              disabled={page <= 1}
              onClick={() => {
                setPage(page - 1);
              }}
            >
              Previous
            </button>
            <span>Page {page}</span>
            <button
              className="secondary"
              disabled={page * query.data.meta.pageSize >= query.data.meta.total}
              onClick={() => {
                setPage(page + 1);
              }}
            >
              Next
            </button>
          </div>
        </>
      )}
      {selected && (
        <Dialog
          title="Audit event details"
          close={() => {
            setSelected(null);
          }}
        >
          <p className="text-sm wrap-anywhere">
            {formatDate(selected.createdAt, timeZone)} · {selected.action} · {selected.entityType} ·{' '}
            {selected.entityId}
          </p>
          <pre className="mt-3 max-h-[50dvh] overflow-auto rounded bg-canvas p-3 text-xs whitespace-pre-wrap wrap-anywhere">
            {JSON.stringify(selected, null, 2)}
          </pre>
        </Dialog>
      )}
    </div>
  );
}
