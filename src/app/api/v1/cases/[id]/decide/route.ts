import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { decisionInput } from '@/modules/cases/dto';
import { decideCase } from '@/modules/cases/service';
export const runtime = 'nodejs';
export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return adminAction(decisionInput, async (cmd, id) => {
    const { data, meta } = await decideCase(cmd, id, request.headers.get('Idempotency-Key'));
    const response = okSingle(data, meta.requestId);
    response.headers.set('X-Request-Id', cmd.requestId);
    return response;
  })(request, context);
}
