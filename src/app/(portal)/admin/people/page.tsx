import { PortalShell } from '@/components/portal/shell';
import { portalData, requirePage } from '@/lib/auth/pages';
import { defaultSearch, directoryQuery, userSearch } from '@/modules/users/dto';
import { directoryOptions } from '@/modules/users/service';
import { Directory } from './directory';

export const metadata = { title: 'People' };

export default async function People({ searchParams }: PageProps<'/admin/people'>) {
  const { create, programId, ...filters } = await searchParams;
  const query = userSearch.safeParse(filters);
  const initial = query.success ? query.data : defaultSearch;
  const actor = await requirePage(`/admin/people${directoryQuery(initial)}`, 'ADMIN');
  const [shell, options] = await Promise.all([portalData(actor), directoryOptions(actor)]);
  const program =
    initial.role === 'STUDENT' && create === '1'
      ? options.programs.find((p) => p.id === programId)
      : undefined;
  return (
    <PortalShell {...shell}>
      <Directory
        options={options}
        initial={initial}
        create={create === '1'}
        programId={program?.id ?? ''}
      />
    </PortalShell>
  );
}
