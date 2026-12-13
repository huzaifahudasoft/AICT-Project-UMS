import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { advancement } from '@/modules/terms/dto';
import { advanceStudentSemesters } from '@/modules/terms/service';

export const runtime = 'nodejs';
export const POST = adminAction(advancement, async (cmd, id) =>
  okSingle(await advanceStudentSemesters(cmd, id), cmd.requestId),
);
