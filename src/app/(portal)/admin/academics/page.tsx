import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
import { catalogQuery, initialSearch, resources, searches } from '@/modules/catalog/dto';
import { getSettings } from '@/modules/catalog/service';
import {
  offeringDefaults,
  offeringSearch,
  planningQuery,
  termDefaults,
  termSearch,
} from '@/modules/terms/dto';
import { Offerings } from './offerings';
import { Terms } from './terms';
import { Academics } from './workspace';

export const metadata = { title: 'Academics' };

export default async function Page({ searchParams }: PageProps<'/admin/academics'>) {
  const { tab, ...query } = await searchParams;
  if (tab === 'terms') {
    const initial = termSearch.safeParse(query).data ?? termDefaults;
    const actor = await requirePage(`/admin/academics${planningQuery(initial, tab)}`, 'ADMIN');
    const [shell, { timezone }] = await Promise.all([portalData(actor), getSettings()]);
    return (
      <PortalShell {...shell}>
        <Terms initial={initial} timezone={timezone} />
      </PortalShell>
    );
  }
  if (tab === 'offerings') {
    const initial = offeringSearch.safeParse(query).data ?? offeringDefaults;
    const actor = await requirePage(`/admin/academics${planningQuery(initial, tab)}`, 'ADMIN');
    return (
      <PortalShell {...await portalData(actor)}>
        <Offerings initial={initial} />
      </PortalShell>
    );
  }
  const resource = resources.find((key) => key === tab) ?? 'departments';
  const initial = searches[resource].safeParse(query).data ?? initialSearch;
  const actor = await requirePage(`/admin/academics${catalogQuery(initial, resource)}`, 'ADMIN');
  return (
    <PortalShell {...await portalData(actor)}>
      <Academics key={resource} resource={resource} initial={initial} />
    </PortalShell>
  );
}
