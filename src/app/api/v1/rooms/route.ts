import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { roomWrite } from '@/modules/catalog/dto';
import { saveRoom } from '@/modules/catalog/service';
import { catalogList } from '../catalog';

export const runtime = 'nodejs';
export const GET = catalogList('rooms');
export const POST = guard('admin', roomWrite, async ({ actor, input, version, requestId }) =>
  okSingle(await saveRoom(actor, input, version, requestId), requestId, 'id' in input ? 200 : 201),
);
