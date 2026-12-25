import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { courseEdit } from '@/modules/catalog/dto';
import { editCourse } from '@/modules/catalog/service';

export const runtime = 'nodejs';
export const PATCH = adminAction(courseEdit, async ({ actor, input, version, requestId }, id) =>
  okSingle(await editCourse(actor, id, input, version, requestId), requestId),
);
