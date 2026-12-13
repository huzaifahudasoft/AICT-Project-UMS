import { guard } from '@/lib/auth/guard';
import { setSessionCookie } from '@/lib/auth/session';
import { empty } from '@/modules/auth/dto';
import { logout } from '@/modules/auth/service';

export const runtime = 'nodejs';
export const POST = guard('account', empty, async ({ actor, requestId }) => {
  await logout(actor, requestId);
  return setSessionCookie(
    new Response(null, {
      status: 204,
      headers: { 'Cache-Control': 'no-store', 'X-Request-Id': requestId },
    }),
  );
});
