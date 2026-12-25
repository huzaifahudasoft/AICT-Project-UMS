import {
  BookOpen,
  BriefcaseBusiness,
  ChartBar,
  ChevronDown,
  ClipboardCheck,
  Clock3,
  GraduationCap,
  Plus,
  Presentation,
  ShieldCheck,
  Table2,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { EmptyState, StatusBadge } from '@/components/ui/feedback';
import { KpiCard } from '@/components/ui/kpi-card';
import { roleLabels } from '@/modules/auth/policy';
import { RosterButton } from './enrollment/roster';
import { pkr, WorkList, type View } from './panels';

const createOptions = [
  ['STUDENT', GraduationCap],
  ['TEACHER', Presentation],
  ['STAFF', BriefcaseBusiness],
  ['ADMIN', ShieldCheck],
] as const;
export function CreateMenu() {
  return (
    <details
      className="relative group print:hidden"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
    >
      <summary className="primary list-none [&::-webkit-details-marker]:hidden">
        <Plus size={18} />
        Create
        <ChevronDown size={15} className="group-open:rotate-180" />
      </summary>
      <div className="panel absolute top-full right-0 z-10 mt-2 w-52 p-2 shadow-lg">
        {createOptions.map(([role, Icon]) => (
          <Link
            className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium hover:bg-canvas"
            key={role}
            href={`/admin/people?role=${role}&create=1`}
          >
            <Icon size={17} className="text-action" />
            {roleLabels[role]} account
          </Link>
        ))}
      </div>
    </details>
  );
}

function Chart({
  title,
  id,
  children,
  table,
}: {
  title: string;
  id: string;
  children: ReactNode;
  table: ReactNode | ((visible: boolean) => ReactNode);
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section id={id} className="panel col-span-full wide:col-span-6">
      <div className="section-head">
        <h2 className="subheading">{title}</h2>
        <button
          type="button"
          className="text-link inline-flex items-center gap-1.5"
          aria-label={`Show ${title.toLowerCase()} ${showTable ? 'chart' : 'table'}`}
          onClick={() => {
            setShowTable(!showTable);
          }}
        >
          {showTable ? (
            <>
              <ChartBar size={16} />
              Chart
            </>
          ) : (
            <>
              <Table2 size={16} />
              Table
            </>
          )}
        </button>
      </div>
      {!showTable && (
        <div aria-hidden={id !== 'enrollment'} className="print:hidden">
          {children}
        </div>
      )}
      <div className={showTable ? 'max-w-full overflow-x-auto' : 'sr-only print:not-sr-only'}>
        <table className="data-table" aria-label={title}>
          {typeof table === 'function' ? table(showTable) : table}
        </table>
      </div>
    </section>
  );
}

type Admin = View<'ADMIN'>;
function Enrollment({ rows }: { rows: Admin['enrollment'] }) {
  return (
    <Chart
      title="Enrollment by section"
      id="enrollment"
      table={(visible) => (
        <>
          <thead>
            <tr>
              <th scope="col">Section</th>
              <th scope="col">Enrolled</th>
              <th scope="col">Capacity</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">
                  {row.code} · {row.section} · {row.title}
                </th>
                <td>{row.enrolled}</td>
                <td>
                  {row.capacity}
                  {visible && (
                    <div>
                      <RosterButton row={row} compact />
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </>
      )}
    >
      {rows.length ? (
        <div className="grid gap-5 p-5">
          {rows.map((row) => (
            <div key={row.id}>
              <div className="mb-1 flex flex-wrap items-center gap-x-3 text-sm">
                <span className="font-semibold">
                  {row.code} · {row.section}{' '}
                  <span className="ml-1 font-normal text-muted">{row.title}</span>
                </span>
                <span className="ml-auto shrink-0 text-muted">
                  <strong className="text-ink">{row.enrolled}</strong> / {row.capacity}
                </span>
                <RosterButton row={row} compact />
              </div>
              <div className="h-2.5 rounded-full bg-line/75">
                <div
                  className="h-full rounded-full bg-action"
                  style={{
                    width: `${String(Math.min(100, (100 * row.enrolled) / row.capacity))}%`,
                  }}
                />
              </div>
            </div>
          ))}
          <div className="flex items-center gap-4 text-xs text-muted">
            <span className="flex items-center gap-2">
              <span className="size-2.5 rounded-sm bg-action" />
              Enrolled
            </span>
            <span className="flex items-center gap-2">
              <span className="size-2.5 rounded-sm bg-line" />
              Available seats
            </span>
          </div>
        </div>
      ) : (
        <EmptyState title="No published sections">
          Select another term to see its enrollments.
        </EmptyState>
      )}
    </Chart>
  );
}

function Fees({ fees }: { fees: Admin['fees'] }) {
  const { invoicedMinor, collectedMinor, outstandingMinor } = fees;
  const percent = invoicedMinor ? (100 * collectedMinor) / invoicedMinor : 0;
  const rows = [
    ['Invoiced', invoicedMinor],
    ['Collected', collectedMinor],
    ['Outstanding', outstandingMinor],
  ] as const;
  return (
    <Chart
      title="Fee summary"
      id="fees"
      table={
        <>
          <thead>
            <tr>
              <th scope="col">Category</th>
              <th scope="col">Amount (PKR)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, n]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{pkr(n)}</td>
              </tr>
            ))}
          </tbody>
        </>
      }
    >
      {invoicedMinor ? (
        <div className="flex min-h-60 flex-wrap items-center justify-evenly gap-6 p-5">
          <div className="relative grid size-40 shrink-0 place-items-center">
            <svg
              className="absolute inset-0 -rotate-90"
              viewBox="0 0 100 100"
              fill="none"
              strokeWidth={11}
            >
              <circle className="stroke-[#efb34f]" cx={50} cy={50} r={43} />
              <circle
                className="stroke-action"
                pathLength={100}
                strokeDasharray={`${String(percent)} 100`}
                cx={50}
                cy={50}
                r={43}
              />
            </svg>
            <div className="text-center">
              <strong className="heading">{Math.round(percent)}%</strong>
              <p className="text-xs text-muted">Collected</p>
            </div>
          </div>
          <dl className="grid min-w-40 gap-3">
            {rows.map(([label, n], i) => (
              <div key={label}>
                <dt className="flex items-center gap-2 text-xs text-muted">
                  <span
                    className={`size-2.5 rounded-sm ${['bg-ink', 'bg-action', 'bg-[#efb34f]'][i] ?? ''}`}
                  />
                  {label}
                </dt>
                <dd className="ml-[18px] font-semibold">{pkr(n)}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <EmptyState title="No invoices issued">
          Issued invoices and posted receipts for this term will appear here.
        </EmptyState>
      )}
    </Chart>
  );
}

const categories = {
  CASE: 'Student case',
  SCHEDULE: 'Calendar',
  INVOICE: 'Finance',
  NOTICE: 'Notice',
};
export function AdminDashboard({ data }: { data: Admin }) {
  const { activeUsersByRole, liveOfferings, fees, enrollment, pendingApprovals } = data;
  const users = activeUsersByRole.reduce((n, row) => n + row.count, 0);
  const enrolled = enrollment.reduce((n, row) => n + row.enrolled, 0);
  return (
    <>
      <KpiCard
        title="Active users"
        icon={Users}
        color="blue"
        value={users}
        href="/admin/people?status=ACTIVE"
      >
        <span className="grid grid-cols-2 gap-x-3 text-xs/5">
          {activeUsersByRole.map(({ role, count }) => (
            <span key={role}>
              {roleLabels[role]} <b className="text-ink">{count}</b>
            </span>
          ))}
        </span>
      </KpiCard>
      <KpiCard title="Live offerings" icon={BookOpen} value={liveOfferings} href="#enrollment">
        {enrolled} enrollments this term
      </KpiCard>
      <KpiCard
        title="Outstanding fees"
        icon={Wallet}
        color="amber"
        value={pkr(fees.outstandingMinor)}
        href="#fees"
      >
        {pkr(fees.collectedMinor)} collected
      </KpiCard>
      <KpiCard
        title="Pending approvals"
        icon={ClipboardCheck}
        color="violet"
        value={pendingApprovals}
        href="#approvals"
      >
        {pendingApprovals ? 'Awaiting your review' : 'All caught up'}
      </KpiCard>
      <Enrollment rows={enrollment} />
      <Fees fees={fees} />
      <WorkList
        title="Pending approvals"
        now={data.generatedAt}
        empty="New requests and submitted drafts will appear here for review."
        rows={data.approvals
          .filter((row) => row.kind !== 'CASE')
          .map((row) => ({
            ...row,
            category: categories[row.kind],
            badge: <StatusBadge icon={Clock3}>Pending</StatusBadge>,
          }))}
      />
    </>
  );
}
