import { z } from 'zod';
import { objectId } from '@/modules/auth/dto';
import { paging } from '@/modules/catalog/dto';
const note = z.string().trim().min(1).max(2000);
export const safeChanges = z
  .strictObject({
    fullName: z.string().trim().min(1).max(120).optional(),
    phone: z
      .string()
      .trim()
      .max(32)
      .regex(/^[\d\s()+.-]*$/)
      .optional(),
    address: z.string().trim().max(300).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one change.');
export const createInput = z.strictObject({
  type: z.literal('INFO_CORRECTION'),
  subject: z.string().trim().min(1).max(200),
  details: note,
  changes: safeChanges,
});
export const caseSearch = paging.omit({ q: true }).extend({
  type: z.enum(['WITHDRAWAL', 'INFO_CORRECTION', 'GENERAL', 'COMPLAINT']).optional(),
  status: z
    .enum(['PENDING', 'REVIEW', 'FORWARDED', 'NEEDS_INFO', 'APPROVED', 'REJECTED'])
    .optional(),
  departmentId: objectId.optional(),
  assigneeId: objectId.optional(),
});
export const eventInput = z.strictObject({
  visibility: z.enum(['PUBLIC', 'INTERNAL']),
  text: note,
});
export const triageInput = z
  .strictObject({
    status: z.enum(['PENDING', 'REVIEW', 'FORWARDED', 'NEEDS_INFO']).optional(),
    assigneeId: objectId.nullable().optional(),
    visibility: z.enum(['PUBLIC', 'INTERNAL']).default('INTERNAL'),
    note: note.optional(),
    version: z.int().positive().optional(),
  })
  .refine(
    (v) => v.status !== undefined || v.assigneeId !== undefined,
    'Provide a stage or assignment.',
  );
export const decisionInput = z
  .strictObject({
    decision: z.enum(['APPROVE', 'REJECT']),
    note: z.string().trim().max(2000).optional(),
    version: z.int().positive().optional(),
  })
  .refine((v) => v.decision !== 'REJECT' || !!v.note, {
    path: ['note'],
    error: 'A rejection reason is required.',
  });
