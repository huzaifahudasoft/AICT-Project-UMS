import { guard } from '@/lib/auth/guard';
import { csrfToken } from '@/lib/auth/session';
import { okSingle } from '@/lib/http/envelope';
import { empty } from '@/modules/auth/dto';

export const runtime = 'nodejs';
export const GET = guard('authenticated', empty, ({ actor, requestId }) =>
  okSingle({ csrfToken: csrfToken(actor.tokenHash) }, requestId),
);
