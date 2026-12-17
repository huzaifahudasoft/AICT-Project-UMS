import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty } from '@/modules/auth/dto';
import { closeTerm } from '@/modules/terms/service';

export const runtime = 'nodejs';
export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return adminAction(empty, async (cmd, id) => {
    const { data, meta } = await closeTerm(cmd, id, request.headers.get('Idempotency-Key'));
    return okSingle(data, meta.requestId);
  })(request, context);
}
