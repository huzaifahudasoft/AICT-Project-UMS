import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
import { Institution } from './institution';
import { Policies } from './policies';

export const metadata = { title: 'Settings' };

export default async function Page() {
  const actor = await requirePage('/admin/settings', 'ADMIN');
  return (
    <PortalShell {...await portalData(actor)}>
      <nav
        aria-label="Breadcrumb"
        className="-mt-3 mb-2 flex items-center gap-2 text-sm text-muted"
      >
        <Link href="/admin" className="text-link inline-flex items-center">
          Admin portal
        </Link>
        <ChevronRight size={14} />
        <span aria-current="page">Settings</span>
      </nav>
      <h1 className="heading max-md:text-2xl">Settings</h1>
      <p className="mt-1 mb-6 text-sm text-muted">
        Manage institution details and academic policies.
      </p>
      <div className="workspace items-start">
        <Institution />
        <Policies />
      </div>
    </PortalShell>
  );
}
