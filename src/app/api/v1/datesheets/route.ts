import { z } from 'zod';
import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { objectId } from '@/modules/auth/dto';
import { listSheets } from '@/modules/datesheets/service';
export const runtime = 'nodejs';
export const GET = guard(
  'authenticated',
  z.strictObject({ termId: objectId.optional() }),
  async ({ input, requestId }) => okSingle(await listSheets(input.termId), requestId),
);
