import { guard } from '@/lib/auth/guard';
import { okList } from '@/lib/http/envelope';
import { objectId } from '@/modules/auth/dto';
import { rosterSearch } from '@/modules/enrollment/dto';
import { getOfferingRoster } from '@/modules/enrollment/service';

export const runtime = 'nodejs';
export function GET(request: Request, { params }: RouteContext<'/api/v1/offerings/[id]/roster'>) {
  return guard('authenticated', rosterSearch, async ({ actor, input, requestId }) => {
    const id = objectId.parse((await params).id);
    const { data, total } = await getOfferingRoster(actor, id, input);
    return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
  })(request);
}
