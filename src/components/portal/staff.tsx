import { Clock3, LockKeyhole, ShieldCheck, ShieldOff } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { EmptyState, StatusBadge } from '@/components/ui/feedback';
import { KpiCard } from '@/components/ui/kpi-card';
import { WorkList, type View } from './panels';
import { deskRoute, deskTools, useAccount } from './shell';

const descriptions = {
  'registry.read': 'Active students',
  'calendar.draft': 'Your schedule drafts',
  'finance.draft': 'Your fee proposals',
  'finance.post': 'Outstanding vouchers',
  'cases.triage': 'Assigned and available cases',
  'notices.draft': 'Your department drafts',
};
const actions = {
  VIEW: 'View registration',
  CLAIM: 'Claim case',
  REVIEW: 'Review and forward',
  POST: 'Verify receipt',
  AWAITING_ADMIN: 'Awaiting Admin',
};
export function StaffDashboard({ data }: { data: View<'STAFF'> }) {
  const { termId } = useAccount();
  const tool = useSearchParams().get('tool');
  const queues = data.queues.filter((q) => q.grant !== 'cases.triage');
  const active = queues.find((q) => q.grant === tool);
  if (!data.grants.length)
    return (
      <section className="panel col-span-full py-8">
        <EmptyState icon={ShieldOff} title="No desk permissions assigned">
          Contact your Admin with your employee ID and department to request access. You can still
          use your profile and read notifications.
        </EmptyState>
      </section>
    );
  const home = termId ? `/staff?termId=${termId}` : '/staff';
  if (tool && !active)
    return (
      <div className="panel col-span-full" role="alert">
        <EmptyState
          icon={LockKeyhole}
          title="Access denied"
          action={
            <Link href={home} className="secondary">
              Return to overview
            </Link>
          }
        >
          This tool is not available with your current grants. Contact your Admin to request access.
        </EmptyState>
      </div>
    );
  const jobs = queues.filter((q) => q.grant !== 'registry.read');
  const rows = (active ? [active] : jobs.length ? jobs : queues)
    .flatMap((queue) =>
      queue.items.map((row) => ({
        ...row,
        category: deskTools[queue.grant].title,
        badge:
          row.next === 'AWAITING_ADMIN' ? (
            <StatusBadge icon={Clock3}>Awaiting Admin</StatusBadge>
          ) : (
            <StatusBadge tone="good" icon={ShieldCheck}>
              {actions[row.next]}
            </StatusBadge>
          ),
      })),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return (
    <>
      <section className="panel col-span-full flex flex-wrap items-center gap-3 px-5 py-4">
        <h2 className="mr-1 text-sm font-semibold">Active grants</h2>
        {data.grants.map((grant) => (
          <StatusBadge key={grant} icon={ShieldCheck} tone="good">
            {grant}
          </StatusBadge>
        ))}
      </section>
      {queues.map(({ grant, count }, i) => {
        const { Icon, title } = deskTools[grant];
        const route = deskRoute(grant);
        return (
          <KpiCard
            key={grant}
            columns={queues.length}
            title={title}
            icon={Icon}
            color={i % 2 ? 'blue' : 'teal'}
            value={count}
            href={
              grant === 'registry.read'
                ? route
                : grant === 'calendar.draft'
                  ? `${route}${termId ? `?termId=${termId}` : ''}`
                  : `${route}${termId ? `&termId=${termId}` : ''}#work`
            }
          >
            {descriptions[grant]}
          </KpiCard>
        );
      })}
      <WorkList
        staff
        title={active ? deskTools[active.grant].title : 'Work queue'}
        rows={rows}
        now={data.generatedAt}
        empty="No records in this queue. Check your other granted tools or select another term."
        action={
          active ? (
            <Link href={home} className="text-link inline-flex items-center">
              All queues
            </Link>
          ) : undefined
        }
      />
    </>
  );
}
