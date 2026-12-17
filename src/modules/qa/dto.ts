import { z } from 'zod';
import { objectId } from '@/modules/auth/dto';
import { paging } from '@/modules/catalog/dto';
const instant = z.iso.datetime({ offset: true });
const question = z.strictObject({
  key: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(200),
});
const questions = z
  .array(question)
  .min(1)
  .max(50)
  .refine(
    (rows) => new Set(rows.map((r) => r.key)).size === rows.length,
    'Question keys must be unique.',
  );
export const formCreate = z
  .strictObject({
    offeringId: objectId,
    opensAt: instant,
    closesAt: instant,
    questions,
    minimum: z.int().min(5).max(100000),
  })
  .refine((r) => Date.parse(r.opensAt) < Date.parse(r.closesAt), {
    path: ['closesAt'],
    error: 'Closing time must follow opening time.',
  });
export const formUpdate = z
  .strictObject({
    opensAt: instant.optional(),
    closesAt: instant.optional(),
    questions: questions.optional(),
    minimum: z.int().min(5).max(100000).optional(),
    version: z.int().positive().optional(),
  })
  .refine(
    (r) =>
      r.opensAt !== undefined ||
      r.closesAt !== undefined ||
      r.questions !== undefined ||
      r.minimum !== undefined,
    'Provide an update.',
  );
export const formSearch = paging.omit({ q: true }).extend({
  termId: objectId.optional(),
  offeringId: objectId.optional(),
  status: z.enum(['UPCOMING', 'OPEN', 'CLOSED']).optional(),
});
export const responseInput = z.strictObject({
  ratings: z
    .array(z.strictObject({ key: z.string().trim().min(1).max(64), value: z.int().min(1).max(5) }))
    .min(1)
    .max(50)
    .refine(
      (rows) => new Set(rows.map((r) => r.key)).size === rows.length,
      'Question keys must be unique.',
    ),
});
