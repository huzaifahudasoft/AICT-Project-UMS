import { notFound } from 'next/navigation';
import { PortalShell } from '@/components/portal/shell';
import { roles } from '@/lib/auth';
import { portalData, requirePage } from '@/lib/auth/pages';
import { homes } from '@/modules/auth/policy';

export default async function PortalLayout({ children, params }: LayoutProps<'/[portal]'>) {
  const { portal } = await params;
  const role = roles.find((key) => homes[key] === `/${portal}`);
  if (!role) notFound();
  const actor = await requirePage(homes[role], role);
  return <PortalShell {...await portalData(actor)}>{children}</PortalShell>;
}
