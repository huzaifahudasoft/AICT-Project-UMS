import { guard } from '@/lib/auth/guard';
import { okList } from '@/lib/http/envelope';
import { getTeacherSections } from '@/modules/attendance/service';
import { attendanceQuery } from '../query';
export const runtime = 'nodejs';
export const GET = guard('authenticated', attendanceQuery, async ({ actor, input, requestId }) => {
  const { data, total } = await getTeacherSections(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
