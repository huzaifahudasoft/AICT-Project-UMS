import { EnrollmentWorkspace } from '@/components/portal/enrollment/workspace';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
import { objectId } from '@/modules/auth/dto';

export const metadata = { title: 'Enrollment' };

export default async function Page({ searchParams }: PageProps<'/student/enrollment'>) {
  const termId = objectId.safeParse((await searchParams).termId).data;
  const path = `/student/enrollment${termId ? `?termId=${termId}` : ''}`;
  const actor = await requirePage(path, 'STUDENT');
  return (
    <PortalShell {...await portalData(actor)}>
      <EnrollmentWorkspace key={termId} />
    </PortalShell>
  );
}
