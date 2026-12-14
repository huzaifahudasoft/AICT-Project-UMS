import { guard } from '@/lib/auth/guard';
import { okList } from '@/lib/http/envelope';
import { calendarSearch } from '@/modules/calendar/dto';
import { listCalendar } from '@/modules/calendar/service';

export const runtime = 'nodejs';
export const GET = guard('authenticated', calendarSearch, async ({ actor, input, requestId }) => {
  const { data, total } = await listCalendar(actor, input);
  return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
});
