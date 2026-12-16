import { z } from 'zod';
import { objectId } from '@/modules/auth/dto';
import { paging } from '@/modules/catalog/dto';
export const publishRequest = z.strictObject({ version: z.int().positive() });
export const reopenRequest = z.strictObject({ reason: z.string().trim().min(1).max(2000) });
export const resultsSearch = paging.omit({ q: true }).extend({
  termId: objectId.optional(),
  offeringId: objectId.optional(),
  studentId: objectId.optional(),
});
export const ownSearch = resultsSearch.omit({ studentId: true });
export const publication = z.strictObject({
  id: objectId,
  offeringId: objectId,
  publicationNo: z.int().positive(),
  version: z.int().positive(),
  count: z.int().nonnegative(),
});
export type ResultsSearch = z.infer<typeof resultsSearch>;
export type PublishRequest = z.infer<typeof publishRequest>;
export type ReopenRequest = z.infer<typeof reopenRequest>;
