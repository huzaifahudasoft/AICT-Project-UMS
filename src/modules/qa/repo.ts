import 'server-only';
import type { ClientSession } from 'mongoose';
import { models as db } from '@/lib/db/modelRegistry';
import { AppError } from '@/lib/http/errors';
export { db };
export async function form(id: string, session: ClientSession | null = null) {
  const row = await db.qaForms.findById(id).session(session);
  if (!row) throw new AppError('NOT_FOUND');
  return row;
}
export async function offering(id: string, session: ClientSession | null = null) {
  const row = await db.offerings.findById(id).session(session).lean();
  if (!row) throw new AppError('NOT_FOUND');
  return row;
}
