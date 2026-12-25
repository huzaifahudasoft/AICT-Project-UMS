import { AssessmentsWorkspace } from '@/components/portal/assessments/workspace';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
export const metadata = { title: 'Results' };
export default async function Page({ params }: PageProps<'/teacher/results/[offeringId]'>) {
  const { offeringId } = await params;
  const actor = await requirePage(`/teacher/results/${offeringId}`, 'TEACHER');
  return (
    <PortalShell {...await portalData(actor)}>
      <AssessmentsWorkspace offeringId={offeringId} mode="results" />
    </PortalShell>
  );
}
