'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { api, single } from '@/lib/auth/client';
import { useAccount } from '../shell';
import { timeZoneLabel, useTimeZone } from '@/lib/time/context';
const names = {
  enrollment: 'Enrollment',
  'attendance-risk': 'Attendance risk',
  'results-distribution': 'Results distribution',
  'finance-aging': 'Finance aging',
  cases: 'Cases',
  'qa-participation': 'QA participation',
} as const;
type Kind = keyof typeof names;
type Choices = {
  terms: { id: string; label: string }[];
  departments: { id: string; label: string }[];
  offerings: { id: string; label: string; termId: string; departmentId: string }[];
};
const summary = z.object({
  kind: z.string(),
  generatedAt: z.string(),
  total: z.number(),
  rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()]))),
});
const label = (key: string) =>
  key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (v) => v.toUpperCase());
const money = (value: number) =>
  `PKR ${Math.floor(value / 100).toLocaleString('en-PK')}.${String(value % 100).padStart(2, '0')}`;
export function ReportsView({ choices }: { choices: Choices }) {
  const { user, auth } = useAccount();
  const timeZone = useTimeZone();
  const staff = user.role === 'STAFF';
  const permitted: Kind[] =
    user.role === 'ADMIN'
      ? (Object.keys(names) as Kind[]).filter(
          (kind) => kind !== 'cases' && kind !== 'qa-participation',
        )
      : user.role === 'TEACHER'
        ? ['enrollment', 'attendance-risk', 'results-distribution']
        : [
            ...(user.capabilities.includes('registry.read') ? ['enrollment' as const] : []),
            ...(user.capabilities.includes('finance.draft') ||
            user.capabilities.includes('finance.post')
              ? ['finance-aging' as const]
              : []),
          ];
  const [kind, setKind] = useState<Kind>(permitted[0] ?? 'enrollment');
  const [term, setTerm] = useState('');
  const [department, setDepartment] = useState('');
  const [offering, setOffering] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const params = new URLSearchParams();
  if (term && kind !== 'cases') params.set('termId', term);
  if (department && !staff) params.set('departmentId', department);
  if (offering && kind !== 'cases' && kind !== 'finance-aging') params.set('offeringId', offering);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const queryString = params.toString();
  const query = useQuery({
    queryKey: ['report', user.id, kind, queryString],
    queryFn: async ({ signal }) =>
      (
        await api(`reports/${kind}${queryString ? `?${queryString}` : ''}`, single(summary), {
          auth,
          signal,
        })
      ).data,
  });
  const canExport =
    !staff && (user.role === 'ADMIN' || kind === 'enrollment' || kind === 'attendance-risk');
  async function download() {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(
        `/api/v1/reports/${kind}/export${queryString ? `?${queryString}` : ''}`,
        { credentials: 'same-origin', cache: 'no-store' },
      );
      if (!response.ok) {
        const body: unknown = await response.json();
        const parsed = z.object({ error: z.object({ message: z.string() }) }).safeParse(body);
        throw new Error(
          parsed.success ? parsed.data.error.message : 'Unable to export this report.',
        );
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const filename =
        response.headers.get('content-disposition')?.match(/filename="([A-Za-z0-9._-]+)"/)?.[1] ??
        `${kind}.csv`;
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to export this report.');
    } finally {
      setBusy(false);
    }
  }
  const rows = query.data?.rows ?? [];
  const keys = rows.length ? Object.keys(rows[0] ?? {}).filter((k) => !k.endsWith('PKR')) : [];
  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="heading">Reports</h1>
          <p className="text-muted">Scoped operational data and summaries.</p>
        </div>
        {canExport && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => {
              void download();
            }}
          >
            {busy ? 'Exporting…' : 'Export CSV'}
          </button>
        )}
      </div>
      <section
        className="panel grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3"
        aria-label="Report filters"
      >
        <label>
          Report kind
          <select
            className="control"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as Kind);
              setError('');
            }}
          >
            {permitted.map((k) => (
              <option key={k} value={k}>
                {names[k]}
              </option>
            ))}
          </select>
        </label>
        {kind !== 'cases' && (
          <label>
            Term
            <select
              className="control"
              value={term}
              onChange={(e) => {
                setTerm(e.target.value);
                setOffering('');
              }}
            >
              <option value="">All terms</option>
              {choices.terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {user.role === 'ADMIN' && (
          <label>
            Department
            <select
              className="control"
              value={department}
              onChange={(e) => {
                setDepartment(e.target.value);
                setOffering('');
              }}
            >
              <option value="">All departments</option>
              {choices.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {!['finance-aging', 'cases'].includes(kind) && (
          <label>
            Offering
            <select
              className="control"
              value={offering}
              onChange={(e) => {
                setOffering(e.target.value);
              }}
            >
              <option value="">All offerings</option>
              {choices.offerings
                .filter(
                  (o) =>
                    (!term || o.termId === term) && (!department || o.departmentId === department),
                )
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label>
          From ({timeZoneLabel(timeZone)})
          <input
            className="control"
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
            }}
          />
        </label>
        <label>
          To ({timeZoneLabel(timeZone)})
          <input
            className="control"
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
            }}
          />
        </label>
      </section>
      {error && (
        <p role="alert" className="feedback">
          {error}
        </p>
      )}
      {query.isPending ? (
        <LoadingSkeleton list />
      ) : query.error ? (
        <ErrorState
          error={query.error}
          retry={() => {
            void query.refetch();
          }}
        />
      ) : (
        <>
          <section className="panel flex flex-wrap gap-3 p-4">
            <StatusBadge>{names[kind]}</StatusBadge>
            <span>{query.data.total} records</span>
            <span className="text-sm text-muted">
              Generated{' '}
              {new Intl.DateTimeFormat('en-PK', {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone,
              }).format(new Date(query.data.generatedAt))}{' '}
            </span>
          </section>
          {!rows.length ? (
            <div className="panel">
              <EmptyState title="No report data">No records match these filters.</EmptyState>
            </div>
          ) : (
            <div className="panel max-w-full overflow-x-auto">
              <table className="w-full text-left text-sm" aria-label={`${names[kind]} report`}>
                <thead>
                  <tr>
                    {keys.map((k) => (
                      <th key={k} className="border-b border-line p-3 whitespace-nowrap">
                        {label(k)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr key={i}>
                      {keys.map((k) => (
                        <td key={k} className="border-b border-line p-3 whitespace-nowrap">
                          {row[k] == null
                            ? 'Suppressed'
                            : kind === 'finance-aging' &&
                                k.endsWith('Minor') &&
                                typeof row[k] === 'number'
                              ? money(row[k])
                              : String(row[k])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
