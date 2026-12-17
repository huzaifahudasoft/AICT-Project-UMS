import 'server-only';
import type { ClientSession } from 'mongoose';
import { models as db } from '@/lib/db/modelRegistry';
import { AppError } from '@/lib/http/errors';
export { db };
export async function announcement(id: string, session: ClientSession | null = null) {
  const row = await db.announcements.findById(id).session(session);
  if (!row) throw new AppError('NOT_FOUND');
  return row;
}
