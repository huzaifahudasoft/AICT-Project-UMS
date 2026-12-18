'use client';
import { Printer } from 'lucide-react';
import { StatusBadge } from '@/components/ui/feedback';
import { pkr, type Invoice } from './types';
const label = (
  value:
    | string
    | { name?: string | undefined; code?: string | undefined; rollOrEmpId?: string | undefined },
) =>
  typeof value === 'string'
    ? value
    : [value.code, value.name, value.rollOrEmpId].filter(Boolean).join(' · ');
export function VoucherPrint({ invoice }: { invoice: Invoice }) {
  const snapshot = invoice.snapshot;
  return (
    <article className="voucher panel grid gap-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="subheading">
            {snapshot?.institution === 'Campus Atlas' ? 'UMS' : (snapshot?.institution ?? 'UMS')}
          </h2>
          <p className="font-semibold">Fee Voucher · {invoice.voucherNo ?? 'Draft'}</p>
        </div>
        <button
          type="button"
          className="secondary print:hidden"
          onClick={() => {
            window.print();
          }}
        >
          <Printer size={16} /> Print Voucher / Receipt
        </button>
      </div>
      {snapshot && (
        <div className="grid gap-1 text-sm">
          <p>Student: {label(snapshot.student)}</p>
          <p>Program: {label(snapshot.program)}</p>
          <p>Term: {label(snapshot.term)}</p>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="data-table min-w-[400px]" aria-label="Fee lines">
          <thead>
            <tr>
              <th scope="col">Description</th>
              <th scope="col">Amount</th>
            </tr>
          </thead>
          <tbody>
            {invoice.lines.map((line, i) => (
              <tr key={`${line.label}-${String(i)}`}>
                <th scope="row" className="text-left">
                  {line.label}
                </th>
                <td>{pkr(line.amountMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="font-semibold">Installments</h3>
      <div className="overflow-x-auto">
        <table className="data-table min-w-[560px]" aria-label="Installment allocation">
          <thead>
            <tr>
              <th scope="col">Due date</th>
              <th scope="col">Amount</th>
              <th scope="col">Paid</th>
              <th scope="col">Due</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {invoice.installmentAllocations.map((item) => (
              <tr key={item.key}>
                <td>{item.dueDate}</td>
                <td>{pkr(item.amountMinor)}</td>
                <td>{pkr(item.paidMinor)}</td>
                <td>{pkr(item.balanceMinor)}</td>
                <td>{item.paymentStatus}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="font-semibold">Receipt history</h3>
      {invoice.receipts?.length ? (
        <ul className="grid gap-3">
          {invoice.receipts.map((r) => (
            <li key={r.id} className="rounded border border-line p-3 text-sm">
              <p>
                {r.reference} · {r.paidOn} · {pkr(r.amountMinor)}
              </p>
              {r.reversedAt && (
                <p className="mt-2">
                  <StatusBadge tone="danger">Reversed</StatusBadge> {r.reversalReason}
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No receipts recorded.</p>
      )}
      <div className="grid gap-1 border-t border-line pt-3 text-sm">
        <p>Total: {pkr(invoice.totalMinor)}</p>
        <p>Net paid: {pkr(invoice.netPaidMinor)}</p>
        <p className="font-semibold">Balance due: {pkr(invoice.balanceMinor)}</p>
      </div>
    </article>
  );
}
