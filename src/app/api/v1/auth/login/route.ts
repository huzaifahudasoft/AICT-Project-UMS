import { readInput, respond, sessionResponse } from '@/lib/auth/guard';
import { limitLogin } from '@/lib/auth/rateLimit';
import { requireOrigin } from '@/lib/auth/session';
import { AppError } from '@/lib/http/errors';
import { signIn } from '@/modules/auth/dto';
import { login } from '@/modules/auth/service';

export const runtime = 'nodejs';

export function POST(request: Request) {
  return respond(request, async (requestId) => {
    requireOrigin(request.headers);
    if (
      request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
      'application/json'
    )
      throw new AppError('BAD_REQUEST');
    const input = await readInput(request, signIn);
    const clear = limitLogin(request.headers, input.login);
    const issued = await login(input, requestId);
    clear();
    return sessionResponse(issued, requestId);
  });
}
