import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { departmentCreate } from '@/modules/catalog/dto';
import { createDepartment } from '@/modules/catalog/service';
import { catalogList } from '../catalog';

export const runtime = 'nodejs';
export const GET = catalogList('departments');
export const POST = guard('admin', departmentCreate, async ({ actor, input, requestId }) =>
  okSingle(await createDepartment(actor, input, requestId), requestId, 201),
);
