import { BatchSelector } from '@/components/portal/teacher/batches';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
export const metadata = { title: 'Results' };
export default async function Page() {
  const actor = await requirePage('/teacher/results', 'TEACHER');
  return (
    <PortalShell {...await portalData(actor)}>
      <BatchSelector area="results" />
    </PortalShell>
  );
}
