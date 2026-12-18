import { CalendarDays } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';

export const metadata = { title: 'DateSheet' };

export default async function Page() {
  const actor = await requirePage('/student/datesheets', 'STUDENT');
  return (
    <PortalShell {...await portalData(actor)}>
      <section className="panel">
        <EmptyState icon={CalendarDays} title="DateSheet">
          DateSheet is coming soon.
        </EmptyState>
      </section>
    </PortalShell>
  );
}
