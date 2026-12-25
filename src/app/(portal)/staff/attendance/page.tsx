import Link from 'next/link';
import { LockKeyhole } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { requirePage } from '@/lib/auth/pages';
export default async function Page() {
  await requirePage('/staff/attendance', 'STAFF');
  return (
    <main id="main" className="mx-auto grid min-h-dvh max-w-lg items-center p-4">
      <div role="alert" className="panel">
        <EmptyState
          icon={LockKeyhole}
          title="Access denied"
          action={
            <Link className="secondary" href="/staff">
              Return to overview
            </Link>
          }
        >
          Staff accounts cannot access attendance records.
        </EmptyState>
      </div>
    </main>
  );
}
