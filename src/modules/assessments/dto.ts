import { Decimal } from 'decimal.js';
import { z } from 'zod';
import { objectId } from '@/modules/auth/dto';

const D = Decimal.clone({ precision: 80 });
const numeric = z
  .string()
  .trim()
  .regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,12})?$/, 'Enter a non-negative decimal.');
const positive = z
  .union([numeric, z.number().nonnegative().transform(String).pipe(numeric)])
  .refine((s) => numeric.safeParse(s).success && new D(s).gt(0), 'Enter a positive decimal.');
const key = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(64);
const group = z.enum(['QUIZ', 'ASSIGNMENT', 'MIDTERM', 'FINAL']);
export const planItem = z.strictObject({
  key,
  group,
  name: z.string().trim().min(1).max(100),
  maximum: positive,
  weight: positive,
});
export const planRequest = z
  .strictObject({ items: planItem.array().min(4).max(100) })
  .superRefine(({ items }, ctx) => {
    if (new Set(items.map((i) => i.key)).size !== items.length)
      ctx.addIssue({ code: 'custom', path: ['items'], message: 'Item keys must be distinct.' });
    if (new Set(items.map((i) => i.name.toLocaleLowerCase('en'))).size !== items.length)
      ctx.addIssue({ code: 'custom', path: ['items'], message: 'Item names must be distinct.' });
    if (new Set(items.map((i) => i.group)).size !== 4)
      ctx.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'Include all four assessment groups.',
      });
    if (
      items.every((i) => numeric.safeParse(i.weight).success) &&
      !items.reduce((sum, i) => sum.plus(i.weight), new D(0)).eq(100)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'Weights must total exactly 100%.',
      });
  });
export const planSearch = z.strictObject({ offeringId: objectId });
export const marksRequest = z
  .strictObject({
    scores: z
      .array(z.strictObject({ enrollmentId: objectId, itemKey: key, score: numeric.nullable() }))
      .min(1)
      .max(10000),
  })
  .superRefine(({ scores }, ctx) => {
    if (new Set(scores.map((s) => `${s.enrollmentId}:${s.itemKey}`)).size !== scores.length)
      ctx.addIssue({ code: 'custom', path: ['scores'], message: 'Duplicate score cells.' });
  });
export type PlanRequest = z.infer<typeof planRequest>;
export type MarksRequest = z.infer<typeof marksRequest>;
