import 'server-only';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { AppError } from '@/lib/http/errors';

let dummyHash: Promise<string> | undefined;

export function temporaryPassword() {
  return `Ca1!${randomBytes(18).toString('base64url')}`;
}

export function hashPassword(password: string) {
  if (bcrypt.truncates(password)) throw new AppError('VALIDATION_FAILED');
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, encoded?: string) {
  // Unknown and disabled accounts do the same work as active ones.
  dummyHash ??= hashPassword(temporaryPassword());
  const fallback = await dummyHash;
  const matched = await bcrypt.compare(password, encoded ?? fallback);
  return Boolean(encoded) && matched && !bcrypt.truncates(password);
}
