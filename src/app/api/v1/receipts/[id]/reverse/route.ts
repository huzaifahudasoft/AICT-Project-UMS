import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { receiptReverse } from '@/modules/finance/dto';
import { reverseReceipt } from '@/modules/finance/service';
export const runtime = 'nodejs';
export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return adminAction(receiptReverse, async (cmd, id) => {
    const { data, meta } = await reverseReceipt(cmd, id, request.headers.get('Idempotency-Key'));
    const response = okSingle(data, meta.requestId);
    response.headers.set('X-Request-Id', cmd.requestId);
    return response;
  })(request, context);
}
