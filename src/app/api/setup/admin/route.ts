import { readInput, respond } from '@/lib/auth/guard';
import { limitLogin } from '@/lib/auth/rateLimit';
import { requireOrigin } from '@/lib/auth/session';
import { okSingle } from '@/lib/http/envelope';
import { AppError } from '@/lib/http/errors';
import { setupInput } from '@/modules/setup/dto';
import { createInitialAdmin, setupAvailable } from '@/modules/setup/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function POST(request: Request) {
  return respond(request, async (requestId) => {
    if (!(await setupAvailable())) throw new AppError('NOT_FOUND');
    requireOrigin(request.headers);
    if (
      request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
      'application/json'
    )
      throw new AppError('BAD_REQUEST');
    const clear = limitLogin(request.headers, 'admin-setup');
    const input = await readInput(request, setupInput);
    await createInitialAdmin(input, requestId);
    clear();
    return okSingle({ created: true }, requestId, 201);
  });
}
