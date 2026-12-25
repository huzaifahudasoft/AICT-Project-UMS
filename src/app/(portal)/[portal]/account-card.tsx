'use client';

import { ArrowLeft, KeyRound, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useAccount } from '@/components/portal/shell';
import { StatusBadge } from '@/components/ui/feedback';
import { RecordPage } from '@/components/ui/record-page';
import { homes, roleLabels } from '@/modules/auth/policy';

export function AccountCard() {
  const { user, edit, info, termId } = useAccount();
  const home = homes[user.role];
  const items = [
    [user.role === 'STUDENT' ? 'Roll ID' : 'Employee ID', user.rollOrEmpId],
    ['Email', user.email],
    ['Department', info.department],
    ['Program', info.program],
    ['Semester', user.semesterNo],
    ['Phone', user.phone || 'Not added'],
    ['Address', user.address || 'Not added'],
  ] as const;
  return (
    <>
      <Link
        href={termId ? `${home}?termId=${termId}` : home}
        className="text-link inline-flex items-center gap-2"
      >
        <ArrowLeft size={16} />
        Back to overview
      </Link>
      <h1 className="heading mb-6">My profile</h1>
      <div className="workspace items-start">
        <div className="panel p-5 wide:col-span-7">
          <RecordPage
            title={user.fullName}
            subtitle={roleLabels[user.role]}
            status={<StatusBadge tone="good">Active</StatusBadge>}
            overview={
              <>
                <dl className="divide-y divide-line text-sm">
                  {items.map(
                    ([label, value]) =>
                      value && (
                        <div
                          key={label}
                          className="grid grid-cols-[minmax(6rem,32%)_1fr] gap-3 py-3"
                        >
                          <dt className="text-muted">{label}</dt>
                          <dd className="font-medium wrap-anywhere">{value}</dd>
                        </div>
                      ),
                  )}
                </dl>
                <button className="primary mt-3" onClick={edit}>
                  <Pencil size={15} /> Edit contact
                </button>
              </>
            }
          />
        </div>
        <section className="panel p-5 wide:col-span-5">
          <h2 className="subheading">Account security</h2>
          <p className="mt-2 mb-4 text-sm/6 text-muted">
            Changing your password signs you out on other devices. If you lose access, contact your
            university administrator.
          </p>
          <Link
            className="secondary"
            href={`/change-password?next=${encodeURIComponent(`${home}?view=profile`)}`}
          >
            <KeyRound size={17} />
            Change password
          </Link>
        </section>
      </div>
    </>
  );
}
