import { AppError } from '@/lib/http/errors';
import type { Principal } from '@/modules/auth/service';
export function requireAuthor(actor: Principal) {
  if (actor.user.role !== 'ADMIN' && actor.user.role !== 'TEACHER') throw new AppError('FORBIDDEN');
}
