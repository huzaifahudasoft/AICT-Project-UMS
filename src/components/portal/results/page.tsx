import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
import { ResultsWorkspace } from './workspace';
export async function ResultsPage({ role }: { role: 'ADMIN' | 'TEACHER' | 'STUDENT' }) {
  const actor = await requirePage(`/${role.toLowerCase()}/results`, role);
  return (
    <PortalShell {...await portalData(actor)}>
      <ResultsWorkspace />
    </PortalShell>
  );
}
