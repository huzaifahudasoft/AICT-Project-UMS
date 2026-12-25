import { adminAction } from '@/lib/auth/guard';
import { models as db } from '@/lib/db/modelRegistry';
import { AppError } from '@/lib/http/errors';
import { policyCreate } from '@/modules/catalog/dto';

export const runtime = 'nodejs';
export const PATCH = adminAction(policyCreate.partial(), async (_cmd, id) => {
  if (!(await db.policies.exists({ _id: id }))) throw new AppError('NOT_FOUND');
  throw new AppError('CONFLICT', 'Policy revisions are immutable. Create a new revision instead.');
});
