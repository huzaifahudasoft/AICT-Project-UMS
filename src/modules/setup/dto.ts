import { z } from 'zod';
import { strongPassword } from '@/modules/auth/dto';
import { createUser } from '@/modules/users/dto';

export const setupInput = z
  .strictObject({
    setupSecret: z.string().min(1).max(1024),
    fullName: z.preprocess(
      (value) =>
        value === undefined || (typeof value === 'string' && !value.trim())
          ? 'Campus Administrator'
          : value,
      createUser.shape.fullName,
    ),
    email: createUser.shape.email,
    password: strongPassword,
    confirmPassword: z.string().max(1024),
  })
  .refine(({ password, confirmPassword }) => password === confirmPassword, {
    path: ['confirmPassword'],
    error: 'Passwords do not match.',
  });
export type SetupInput = z.infer<typeof setupInput>;
