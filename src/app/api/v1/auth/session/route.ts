import { guard } from '@/lib/auth/guard';
import { okSingle } from '@/lib/http/envelope';
import { empty } from '@/modules/auth/dto';
import { sessionDto } from '@/modules/auth/service';

export const runtime = 'nodejs';
export const GET = guard('account', empty, ({ actor, requestId }) =>
  okSingle(sessionDto(actor), requestId),
);
