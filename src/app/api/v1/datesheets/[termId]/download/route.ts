import { download, identity, respond } from '@/modules/datesheets/service';
export const runtime = 'nodejs';
export function GET(request: Request, context: { params: Promise<{ termId: string }> }) {
  return respond(request, async () => {
    await identity(request);
    return download((await context.params).termId);
  });
}
