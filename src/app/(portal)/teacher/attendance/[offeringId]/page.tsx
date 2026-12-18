import { AttendanceWorkspace } from '@/components/portal/attendance/workspace';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
export const metadata = { title: 'Attendance' };
export default async function Page({ params }: PageProps<'/teacher/attendance/[offeringId]'>) {
  const { offeringId } = await params;
  const actor = await requirePage(`/teacher/attendance/${offeringId}`, 'TEACHER');
  return (
    <PortalShell {...await portalData(actor)}>
      <AttendanceWorkspace today={new Date().toISOString()} offeringId={offeringId} />
    </PortalShell>
  );
}
