import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { programCreate } from '@/modules/catalog/dto';
import { createProgram } from '@/modules/catalog/service';
import { catalogList } from '../catalog';

export const runtime = 'nodejs';
export const GET = catalogList('programs');
export const POST = guard('admin', programCreate, async ({ actor, input, requestId }) =>
  okSingle(await createProgram(actor, input, requestId), requestId, 201),
);
