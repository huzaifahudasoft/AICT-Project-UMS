import { LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/ui/feedback';
import type { Role } from '@/lib/auth';
import { requirePage } from '@/lib/auth/pages';

export async function SettingsDenied({ role }: { role: Exclude<Role, 'ADMIN'> }) {
  const home = `/${role.toLowerCase()}`;
  await requirePage(`${home}/settings`, role);
  return (
    <main id="main" className="mx-auto grid min-h-dvh max-w-lg items-center p-4">
      <div role="alert" className="panel">
        <EmptyState
          icon={LockKeyhole}
          title="Access denied"
          action={
            <Link className="secondary" href={home}>
              Return to overview
            </Link>
          }
        >
          Your account cannot access settings or policies.
        </EmptyState>
      </div>
    </main>
  );
}
