import { z } from 'zod';
import { objectId } from '@/modules/auth/dto';
import { paging } from '@/modules/catalog/dto';
export const auditSearch = paging
  .omit({ q: true })
  .extend({
    actorId: objectId.optional(),
    action: z.string().trim().min(1).max(100).optional(),
    entityType: z.string().trim().min(1).max(100).optional(),
    entityId: objectId.optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    path: ['to'],
    error: 'End date must follow start date.',
  });
