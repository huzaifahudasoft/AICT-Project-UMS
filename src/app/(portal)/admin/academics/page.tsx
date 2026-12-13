import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
import { catalogQuery, initialSearch, resources, searches } from '@/modules/catalog/dto';
import { Academics } from './workspace';

export const metadata = { title: 'Academics' };

export default async function Page({ searchParams }: PageProps<'/admin/academics'>) {
  const { tab, ...query } = await searchParams;
  const resource = resources.find((key) => key === tab) ?? 'departments';
  const initial = searches[resource].safeParse(query).data ?? initialSearch;
  const actor = await requirePage(`/admin/academics${catalogQuery(initial, resource)}`, 'ADMIN');
  return (
    <PortalShell {...await portalData(actor)}>
      <Academics key={resource} resource={resource} initial={initial} />
    </PortalShell>
  );
}
