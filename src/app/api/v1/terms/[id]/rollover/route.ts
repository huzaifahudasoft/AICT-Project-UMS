import { adminAction } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { rolloverInput } from '@/modules/terms/dto';
import { rolloverTerm } from '@/modules/terms/service';

export const runtime = 'nodejs';
export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return adminAction(rolloverInput, async (cmd, id) => {
    const { data, meta } = await rolloverTerm(cmd, id, request.headers.get('Idempotency-Key'));
    return okSingle(data, meta.requestId);
  })(request, context);
}
