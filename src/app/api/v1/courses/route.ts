import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { courseCreate } from '@/modules/catalog/dto';
import { createCourse } from '@/modules/catalog/service';
import { catalogList } from '../catalog';

export const runtime = 'nodejs';
export const GET = catalogList('courses');
export const POST = guard('admin', courseCreate, async ({ actor, input, requestId }) =>
  okSingle(await createCourse(actor, input, requestId), requestId, 201),
);
