import { AssessmentsWorkspace } from '@/components/portal/assessments/workspace';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
export const metadata = { title: 'Assessments' };
export default async function Page() {
  const actor = await requirePage('/teacher/assessments', 'TEACHER');
  return (
    <PortalShell {...await portalData(actor)}>
      <AssessmentsWorkspace />
    </PortalShell>
  );
}
