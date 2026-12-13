import { z } from 'zod';
import { roles } from '@/lib/auth';

export const themes = ['SYSTEM', 'LIGHT', 'DARK'] as const;
export const empty = z.strictObject({});
export const objectId = z
  .string()
  .regex(/^[a-f\d]{24}$/i, 'Invalid record ID.')
  .toLowerCase();
export function normalizeLogin(value: string) {
  const login = value.trim();
  return login.includes('@') ? login.toLowerCase() : login.toUpperCase();
}

const credential = z.string().min(1, 'Enter your password.').max(1024);
export const signIn = z.strictObject({
  login: z.string().trim().min(1, 'Enter your email or roll/employee ID.').max(254),
  password: credential,
});
export const strongPassword = z
  .string()
  .refine((value) => Array.from(value).length >= 8, 'Use at least 8 characters.')
  .regex(/\p{Lu}/u, 'Include an uppercase letter.')
  .regex(/\p{Ll}/u, 'Include a lowercase letter.')
  .regex(/[\p{N}\p{P}\p{S}]/u, 'Include a number or symbol.')
  .refine((value) => new TextEncoder().encode(value).length <= 72, 'Use at most 72 bytes.');
export const changePassword = z
  .strictObject({ currentPassword: credential, newPassword: strongPassword })
  .refine(({ currentPassword, newPassword }) => currentPassword !== newPassword, {
    path: ['newPassword'],
    error: 'Choose a different password.',
  });

export const viewer = z.strictObject({
  id: objectId,
  fullName: z.string(),
  role: z.enum(roles),
  theme: z.enum(themes),
  mustChangePassword: z.boolean(),
});
export const sessionData = z.strictObject({ user: viewer, csrfToken: z.string() });
export type ViewerDto = z.infer<typeof viewer>;
export type SignIn = z.infer<typeof signIn>;
export type ChangePassword = z.infer<typeof changePassword>;
