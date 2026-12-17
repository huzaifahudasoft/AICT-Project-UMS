import { StudentFinance } from '@/components/portal/finance/student';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
export default async function Page() {
  const actor = await requirePage('/student/finance', 'STUDENT');
  return (
    <PortalShell {...await portalData(actor)}>
      <StudentFinance />
    </PortalShell>
  );
}
