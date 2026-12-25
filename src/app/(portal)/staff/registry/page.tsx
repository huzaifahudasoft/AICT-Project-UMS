import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
import { registryDefaults, registryQuery, registrySearch } from '@/modules/staff/dto';
import { canReadRegistry } from '@/modules/staff/policy';
import { AccessDenied, Registry } from './registry';

export const metadata = { title: 'Student registry' };

export default async function Page({ searchParams }: PageProps<'/staff/registry'>) {
  const query = await searchParams;
  const initial = registrySearch.safeParse(query).data ?? registryDefaults;
  const actor = await requirePage(`/staff/registry${registryQuery(initial)}`, 'STAFF');
  if (
    !canReadRegistry(actor) ||
    (query.departmentId && initial.departmentId !== actor.staff?.departmentId)
  )
    return (
      <main id="main" className="mx-auto grid min-h-dvh max-w-lg items-center p-4">
        <AccessDenied />
      </main>
    );
  return (
    <PortalShell {...await portalData(actor)}>
      <Registry initial={initial} />
    </PortalShell>
  );
}
