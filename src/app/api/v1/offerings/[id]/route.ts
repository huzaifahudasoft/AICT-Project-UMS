import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { offeringEdit } from '@/modules/terms/dto';
import { updateOffering } from '@/modules/terms/service';

export const runtime = 'nodejs';
export const PATCH = adminAction(offeringEdit, async (cmd, id) =>
  okSingle(await updateOffering(cmd, id), cmd.requestId),
);
