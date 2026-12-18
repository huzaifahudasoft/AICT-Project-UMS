import { PortalShell } from '@/components/portal/shell';
import { StudentProfile } from '@/components/portal/student-profile';
import { portalData, requirePage } from '@/lib/auth/pages';

export const metadata = { title: 'My profile' };
export default async function Page() {
  const actor = await requirePage('/student/profile', 'STUDENT');
  return (
    <PortalShell {...await portalData(actor)}>
      <div className="space-y-6">
        <h1 className="heading">My profile</h1>
        <StudentProfile editing />
      </div>
    </PortalShell>
  );
}
