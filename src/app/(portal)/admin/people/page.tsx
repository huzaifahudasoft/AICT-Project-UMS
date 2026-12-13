import { Portal } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
import { defaultSearch, directoryQuery, userSearch } from '@/modules/users/dto';
import { directoryOptions } from '@/modules/users/service';
import { Directory } from './directory';

export const metadata = { title: 'People' };

export default async function People({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = userSearch.safeParse(await searchParams);
  const initial = query.success ? query.data : defaultSearch;
  const actor = await requirePage(`/admin/people${directoryQuery(initial)}`, 'ADMIN');
  return (
    <Portal {...portalData(actor)}>
      <Directory options={await directoryOptions(actor)} initial={initial} />
    </Portal>
  );
}
