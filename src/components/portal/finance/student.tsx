'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui/feedback';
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
        : Promise.all(
            (await allPages('invoices', invoice, auth, signal)).map(
              async (row) =>
                (await api(`invoices/${row.id}`, single(invoice), { auth, signal })).data,
            ),
          ),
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
      <div className="grid gap-3 sm:grid-cols-3">
        {(
          [
            ['Total', 'totalMinor'],
            ['Paid', 'netPaidMinor'],
            ['Remaining Due', 'balanceMinor'],
          ] as const
        ).map(([title, field]) => (
          <div className="panel p-6" key={field}>
            <p className="text-sm text-muted">{title}</p>
            <strong className="tabular-nums wrap-anywhere">{pkr(sum(field))}</strong>
          </div>
        ))}
      </div>
      <section className="panel p-6">
        <h2 className="subheading">Invoice &amp; payment history</h2>
        {!rows.length ? (
          <EmptyState title="No issued invoices">Your issued vouchers will appear here.</EmptyState>
        ) : (
          <ul className="mt-4 grid gap-4">
            {rows.map((row) => (
              <li
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-5"
                key={row.id}
              >
                <div>
                  <Link
                    className="text-link inline-flex items-center font-semibold wrap-anywhere"
                    href={`/student/finance/invoices/${row.id}`}
                  >
                    {row.voucherNo}
                  </Link>
                  <p className="text-sm text-muted">Balance {pkr(row.balanceMinor)}</p>
                </div>
                <p className="text-sm text-muted">Paid {pkr(row.netPaidMinor)}</p>
                {row.receipts?.length ? (
                  <ul className="w-full space-y-2 border-t border-line pt-3 text-sm text-muted">
                    {row.receipts.map((receipt) => (
                      <li key={receipt.id}>
                        {receipt.paidOn} · {pkr(receipt.amountMinor)}
                        {receipt.reversedAt ? ' · Reversed' : ''}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
