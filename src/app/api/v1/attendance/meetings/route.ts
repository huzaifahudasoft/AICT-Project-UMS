import { guard } from '@/lib/auth/guard';
import { okList, okSingle } from '@/lib/http/envelope';
import { createMeetingRequest } from '@/modules/attendance/dto';
import { createMeeting, listMeetings } from '@/modules/attendance/service';
import { attendanceQuery } from '../query';
export const runtime = 'nodejs';
export const GET = guard('authenticated', attendanceQuery, async ({ actor, input, requestId }) => {
  const { data, total } = await listMeetings(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
export const POST = guard('authenticated', createMeetingRequest, async (cmd) =>
  okSingle(await createMeeting(cmd), cmd.requestId, 201),
);
