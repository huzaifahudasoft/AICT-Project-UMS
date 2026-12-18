import { AssessmentsWorkspace } from '@/components/portal/assessments/workspace';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
export const metadata = { title: 'Assessments' };
export default async function Page({ params }: PageProps<'/teacher/assessments/[offeringId]'>) {
  const { offeringId } = await params;
  const actor = await requirePage(`/teacher/assessments/${offeringId}`, 'TEACHER');
  return (
    <PortalShell {...await portalData(actor)}>
      <AssessmentsWorkspace offeringId={offeringId} mode="assessments" />
    </PortalShell>
  );
}
