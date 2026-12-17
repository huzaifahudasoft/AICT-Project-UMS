import { StudentFinance } from '@/components/portal/finance/student';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
import { objectId } from '@/modules/auth/dto';
import { notFound } from 'next/navigation';
export default async function Page({ params }: PageProps<'/student/finance/invoices/[id]'>) {
  const { id } = await params;
  if (!objectId.safeParse(id).success) notFound();
  const actor = await requirePage(`/student/finance/invoices/${id}`, 'STUDENT');
  return (
    <PortalShell {...await portalData(actor)}>
      <StudentFinance id={id} />
    </PortalShell>
  );
}
