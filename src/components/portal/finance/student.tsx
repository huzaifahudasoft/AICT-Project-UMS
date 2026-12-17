'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/feedback';
import { api, single } from '@/lib/auth/client';
import { allPages } from '../options';
import { useAccount } from '../shell';
import { invoice, pkr } from './types';
import { VoucherPrint } from './voucher-print';
export function StudentFinance({ id }: { id?: string | undefined }) {
  const { user, auth } = useAccount();
  const query = useQuery({
    queryKey: ['finance', user.id, id ?? 'list'],
    queryFn: async ({ signal }) =>
      id
        ? (await api(`invoices/${id}`, single(invoice), { auth, signal })).data
        : allPages('invoices', invoice, auth, signal),
    gcTime: 0,
  });
  if (query.error)
    return (
      <ErrorState
        error={query.error}
        retry={() => {
          void query.refetch();
        }}
      />
    );
  if (!query.data) return <LoadingSkeleton list />;
  if (!Array.isArray(query.data))
    return (
      <>
        <Link href="/student/finance" className="text-link print:hidden">
          Back to finance
        </Link>
        <VoucherPrint invoice={query.data} />
      </>
    );
  const rows = query.data;
  const sum = (field: 'totalMinor' | 'netPaidMinor' | 'balanceMinor') =>
    rows.reduce((n, row) => n + row[field], 0);
  return (
    <div className="grid gap-4">
      <h1 className="heading">Finance</h1>
      {rows.some((r) => r.overdue) && (
        <p className="feedback" role="alert">
          You have overdue installments.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        {(
          [
            ['Total billed', 'totalMinor'],
            ['Net paid', 'netPaidMinor'],
            ['Remaining balance', 'balanceMinor'],
          ] as const
        ).map(([title, field]) => (
          <div className="panel p-4" key={field}>
            <p className="text-sm text-muted">{title}</p>
            <strong>{pkr(sum(field))}</strong>
          </div>
        ))}
      </div>
      <section className="panel p-4">
        <h2 className="subheading">Invoices</h2>
        {!rows.length ? (
          <EmptyState title="No issued invoices">Your issued vouchers will appear here.</EmptyState>
        ) : (
          <ul className="mt-3 grid gap-3">
            {rows.map((row) => (
              <li
                className="flex flex-wrap items-center justify-between gap-3 rounded border border-line p-3"
                key={row.id}
              >
                <div>
                  <Link
                    className="text-link font-semibold"
                    href={`/student/finance/invoices/${row.id}`}
                  >
                    {row.voucherNo}
                  </Link>
                  <p className="text-sm text-muted">Balance {pkr(row.balanceMinor)}</p>
                </div>
                <StatusBadge tone={row.overdue ? 'danger' : 'neutral'}>
                  {row.paymentStatus}
                </StatusBadge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
