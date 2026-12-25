import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
import { AttendanceWorkspace } from './workspace';

export async function AttendancePage({ role }: { role: 'TEACHER' | 'STUDENT' | 'ADMIN' }) {
  const path = `/${role.toLowerCase()}/attendance`;
  const actor = await requirePage(path, role);
  return (
    <PortalShell {...await portalData(actor)}>
      <AttendanceWorkspace today={new Date().toISOString()} />
    </PortalShell>
  );
}
