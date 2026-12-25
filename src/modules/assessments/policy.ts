import { AppError } from '@/lib/http/errors';
import type { Principal } from '@/modules/auth/service';
export function requireTeacher(actor: Principal, teacherId?: { toString(): string }) {
  if (actor.user.role !== 'TEACHER' || (teacherId && String(actor.user._id) !== String(teacherId)))
    throw new AppError('FORBIDDEN');
}
export function requirePlanReader(actor: Principal, teacherId: { toString(): string }) {
  if (actor.user.role !== 'ADMIN') requireTeacher(actor, teacherId);
}
