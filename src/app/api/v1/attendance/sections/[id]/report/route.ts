import { guard } from '@/lib/auth/guard';
import { okList } from '@/lib/http/envelope';
import { getSectionReport } from '@/modules/attendance/service';
import { objectId } from '@/modules/auth/dto';
import { attendanceQuery } from '../../../query';
export const runtime = 'nodejs';
export function GET(
  request: Request,
  { params }: RouteContext<'/api/v1/attendance/sections/[id]/report'>,
) {
  return guard('authenticated', attendanceQuery, async ({ actor, input, requestId }) => {
    const { data, total } = await getSectionReport(actor, objectId.parse((await params).id), input);
    return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
  })(request);
}
