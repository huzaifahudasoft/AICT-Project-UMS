import { z } from 'zod';
import { objectId } from '@/modules/auth/dto';
import { paging } from '@/modules/catalog/dto';

export const attendanceQuery = paging
  .omit({ q: true })
  .extend({ offeringId: objectId.optional(), date: z.iso.date().optional() });
