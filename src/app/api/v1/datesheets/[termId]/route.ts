import { okSingle } from '@/lib/http/envelope';
import { deleteSheet, putSheet, respond } from '@/modules/datesheets/service';
export const runtime = 'nodejs';
type Context = { params: Promise<{ termId: string }> };
export function PUT(request: Request, context: Context) {
  return respond(request, async (requestId) =>
    okSingle(await putSheet(request, (await context.params).termId, requestId), requestId),
  );
}
export function DELETE(request: Request, context: Context) {
  return respond(request, async (requestId) => {
    await deleteSheet(request, (await context.params).termId, requestId);
    return okSingle({ deleted: true }, requestId);
  });
}
