import {
  ArrowRight,
  BriefcaseBusiness,
  GraduationCap,
  Presentation,
  ShieldCheck,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Portal } from '@/components/portal/shell';
import { roles, staffGrants, type StaffGrant } from '@/lib/auth';
import { portalData, requirePage } from '@/lib/auth/pages';
import { homes, roleLabels } from '@/modules/auth/policy';
import { accountOverview } from '@/modules/users/service';
import { AccountCard } from './account-card';

export const metadata = { title: 'Overview' };
const cards = {
  ADMIN: { Icon: ShieldCheck, label: 'Admins' },
  TEACHER: { Icon: Presentation, label: 'Teachers' },
  STUDENT: { Icon: GraduationCap, label: 'Students' },
  STAFF: { Icon: BriefcaseBusiness, label: 'Staff' },
};
const grantLabels: Record<StaffGrant, string> = {
  'registry.read': 'Look up student registrations',
  'calendar.draft': 'Draft calendar entries',
  'finance.draft': 'Prepare invoice drafts',
  'finance.post': 'Record payments',
  'cases.triage': 'Triage assigned cases',
  'notices.draft': 'Draft department notices',
};

export default async function Overview({ params }: { params: Promise<{ portal: string }> }) {
  const { portal } = await params;
  const role = roles.find((key) => homes[key] === `/${portal}`);
  if (!role) notFound();
  const actor = await requirePage(homes[role], role);
  const { department, program, people } = await accountOverview(actor);
  const grants = staffGrants.filter((grant) => actor.capabilities.includes(grant));
  return (
    <Portal {...portalData(actor)}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="heading">{roleLabels[role]} portal</h1>
          <p className="mt-1 break-words text-muted">Welcome back, {actor.user.fullName}.</p>
        </div>
        {people && (
          <Link className="primary" href="/admin/people">
            <Users size={18} />
            Manage people
          </Link>
        )}
      </div>
      {people && (
        <section
          aria-label="Active people"
          className="mb-6 grid gap-4 md:grid-cols-2 wide:grid-cols-4 wide:gap-6"
        >
          {people.map(({ role, count }) => {
            const { Icon, label } = cards[role];
            return (
              <Link
                key={role}
                href={`/admin/people?role=${role}&status=ACTIVE`}
                className="panel group p-5 hover:border-action"
              >
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Icon className="text-action" size={19} />
                  {label}
                </div>
                <div className="mt-4 flex items-baseline gap-2 text-sm text-muted">
                  <strong className="heading text-ink">{count}</strong> active
                  <ArrowRight className="ml-auto self-center group-hover:text-action" size={18} />
                </div>
              </Link>
            );
          })}
        </section>
      )}
      <div className="grid items-start gap-6 md:grid-cols-2">
        <AccountCard department={department} program={program} />
        <div className="grid gap-6">
          {role === 'STAFF' && (
            <section className="panel p-6">
              <h2 className="subheading">Department access</h2>
              {grants.length ? (
                <ul className="mt-3 grid gap-2 text-sm">
                  {grants.map((grant) => (
                    <li className="flex items-center gap-2" key={grant}>
                      <ShieldCheck size={17} className="text-action" />
                      {grantLabels[grant]}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-muted">
                  No desk permissions assigned. Contact your university administrator with your
                  employee ID to request access.
                </p>
              )}
            </section>
          )}
          <section className="panel p-6">
            <h2 className="subheading">Account security</h2>
            <p className="mt-2 mb-4 text-sm/6 text-muted">
              Changing your password signs you out on other devices. If you lose access, contact
              your university administrator.
            </p>
            <Link className="secondary" href="/change-password">
              Change password
              <ArrowRight size={17} />
            </Link>
          </section>
        </div>
      </div>
    </Portal>
  );
}
