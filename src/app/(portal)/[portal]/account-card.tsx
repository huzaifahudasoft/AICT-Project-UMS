'use client';

import { Pencil } from 'lucide-react';
import { useAccount } from '@/components/portal/shell';

export function AccountCard({
  department,
  program,
}: {
  department: string | undefined;
  program: string | undefined;
}) {
  const { user, edit } = useAccount();
  const items = [
    [user.role === 'STUDENT' ? 'Roll ID' : 'Employee ID', user.rollOrEmpId],
    ['Email', user.email],
    ['Department', department],
    ['Program', program],
    ['Semester', user.semesterNo],
    ['Phone', user.phone || 'Not added'],
    ['Address', user.address || 'Not added'],
  ] as const;
  return (
    <section className="panel px-6 py-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
        <h2 className="subheading">My profile</h2>
        <button className="text-link inline-flex min-h-11 items-center gap-2" onClick={edit}>
          <Pencil size={15} />
          Edit contact
        </button>
      </div>
      <dl className="divide-y divide-line text-sm">
        {items.map(
          ([label, value]) =>
            value && (
              <div key={label} className="grid grid-cols-[minmax(6rem,32%)_1fr] gap-3 py-3">
                <dt className="text-muted">{label}</dt>
                <dd className="font-medium wrap-anywhere">{value}</dd>
              </div>
            ),
        )}
      </dl>
    </section>
  );
}
