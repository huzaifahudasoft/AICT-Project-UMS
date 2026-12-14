import { LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/ui/feedback';
import type { Role } from '@/lib/auth';
import { portalData, requirePage } from '@/lib/auth/pages';
import { objectId } from '@/modules/auth/dto';
import { homes } from '@/modules/auth/policy';
import { PortalShell } from '../shell';
import { CalendarWorkspace } from './workspace';

export async function CalendarPage({
  role,
  searchParams,
}: {
  role: Role;
  searchParams: Promise<{ termId?: string | string[] }>;
}) {
  const termId = objectId.safeParse((await searchParams).termId).data;
  const path = `${homes[role]}/calendar${termId ? `?termId=${termId}` : ''}`;
  const actor = await requirePage(path, role);
  if (role === 'STAFF' && !actor.staff?.grants.includes('calendar.draft'))
    return (
      <main id="main" className="mx-auto grid min-h-dvh max-w-lg items-center p-4">
        <div role="alert" className="panel">
          <EmptyState
            title="Access denied"
            icon={LockKeyhole}
            action={
              <Link className="secondary mt-2" href="/staff">
                Return to overview
              </Link>
            }
          >
            Contact your Admin to request access to the department calendar.
          </EmptyState>
        </div>
      </main>
    );
  return (
    <PortalShell {...await portalData(actor)}>
      <CalendarWorkspace now={new Date().toISOString()} />
    </PortalShell>
  );
}
