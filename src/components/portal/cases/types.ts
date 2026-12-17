import { z } from 'zod';
export const caseRow = z.object({
  id: z.string(),
  caseNo: z.string(),
  studentId: z.string(),
  subject: z.string(),
  details: z.string(),
  type: z.string(),
  status: z.string(),
  version: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
  departmentId: z.string().optional(),
  assigneeId: z.string().nullable().optional(),
  enrollmentId: z.string().nullable(),
  changes: z
    .object({
      fullName: z.string().optional(),
      phone: z.string().optional(),
      address: z.string().optional(),
    })
    .nullable(),
  events: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
        visibility: z.enum(['PUBLIC', 'INTERNAL']),
        stage: z.string(),
        createdAt: z.string(),
      }),
    )
    .optional(),
});
export type CaseRow = z.infer<typeof caseRow>;
