import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { objectId } from '@/modules/auth/dto';
import { receiptPost } from '@/modules/finance/dto';
import { postReceipt } from '@/modules/finance/service';
export const runtime = 'nodejs';
export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return guard('authenticated', receiptPost, async (cmd) => {
    const { data, meta } = await postReceipt(
      cmd,
      objectId.parse((await context.params).id),
      request.headers.get('Idempotency-Key'),
    );
    const response = okSingle(data, meta.requestId, 201);
    response.headers.set('X-Request-Id', cmd.requestId);
    return response;
  })(request);
}
