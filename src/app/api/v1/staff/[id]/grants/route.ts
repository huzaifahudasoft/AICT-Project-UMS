import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { grantWrite } from '@/modules/staff/dto';
import { updateStaffGrants } from '@/modules/staff/service';

export const runtime = 'nodejs';
export const PUT = adminAction(grantWrite, async (cmd, id) =>
  okSingle(await updateStaffGrants(cmd, id), cmd.requestId),
);
