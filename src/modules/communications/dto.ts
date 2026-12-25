import { z } from 'zod';
import { roles } from '@/lib/auth';
import { objectId } from '@/modules/auth/dto';
import { paging } from '@/modules/catalog/dto';

const audience = z.enum(['ALL', 'ROLE', 'DEPARTMENT', 'PROGRAM', 'OFFERING']);
const content = {
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(10000),
  audience,
  targetId: objectId.nullable().optional(),
  targetRole: z.enum(roles).nullable().optional(),
  expiresAt: z.iso.datetime({ offset: true }).nullable().optional(),
};
export const announcementCreate = z.strictObject(content);
export const announcementUpdate = z
  .strictObject({ ...content, version: z.int().positive() })
  .partial()
  .refine((value) => Object.keys(value).some((key) => key !== 'version'), 'Provide an update.');
export const announcementSearch = paging.omit({ q: true });
export const notificationSearch = paging.omit({ q: true }).extend({
  unreadOnly: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});
