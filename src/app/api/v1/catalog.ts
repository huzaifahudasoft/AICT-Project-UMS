import { guard } from '@/lib/auth/guard';
import { okList } from '@/lib/http/envelope';
import { searches, type CatalogSearch, type Resource } from '@/modules/catalog/dto';
import { catalog } from '@/modules/catalog/service';

export function catalogList(resource: Resource) {
  return guard<CatalogSearch>(
    'authenticated',
    searches[resource],
    async ({ actor, input, requestId }) => {
      const { data, total } = await catalog(actor, resource, input);
      return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
    },
  );
}
