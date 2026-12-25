import { DateSheets } from '@/components/portal/datesheets/workspace';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';

export const metadata = { title: 'DateSheet' };
export default async function Page() {
  const actor = await requirePage('/student/datesheets', 'STUDENT');
  return (
    <PortalShell {...await portalData(actor)}>
      <DateSheets />
    </PortalShell>
  );
}
