import { guard } from '@/lib/auth/guard';
import { okList, okSingle } from '@/lib/http/envelope';
import { announcementCreate, announcementSearch } from '@/modules/communications/dto';
import { createAnnouncement, listAnnouncements } from '@/modules/communications/service';
export const runtime = 'nodejs';
export const GET = guard(
  'authenticated',
  announcementSearch,
  async ({ actor, input, requestId }) => {
    const { data, total } = await listAnnouncements(actor, input);
    return okList(data, { requestId, page: input.page, pageSize: input.pageSize, total });
  },
);
export const POST = guard('authenticated', announcementCreate, async (cmd) =>
  okSingle(await createAnnouncement(cmd), cmd.requestId, 201),
);
