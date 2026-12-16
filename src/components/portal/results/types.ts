import { z } from 'zod';
export const result = z.object({
  id: z.string(),
  enrollmentId: z.string(),
  offeringId: z.string(),
  studentId: z.string(),
  termId: z.string(),
  termCode: z.string(),
  courseCode: z.string(),
  courseTitle: z.string(),
  section: z.string(),
  fullName: z.string().optional(),
  rollOrEmpId: z.string().optional(),
  publicationNo: z.number(),
  credits: z.number(),
  total: z.string(),
  letter: z.string(),
  points: z.string(),
  publishedAt: z.string(),
  items: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      group: z.string(),
      maximum: z.string(),
      weight: z.string(),
      score: z.string(),
    }),
  ),
});
export const transcript = z.object({
  studentId: z.string(),
  fullName: z.string(),
  rollOrEmpId: z.string(),
  cgpa: z.string(),
  credits: z.number(),
  terms: z.array(
    z.object({
      termId: z.string(),
      termCode: z.string(),
      gpa: z.string(),
      status: z.enum(['OFFICIAL', 'PROVISIONAL']),
      credits: z.number(),
      results: result.array(),
    }),
  ),
});
export const plan = z.object({
  id: z.string(),
  version: z.number(),
  status: z.enum(['DRAFT', 'LOCKED', 'PUBLISHED']),
  publicationNo: z.number(),
  reopenReason: z.string().nullable(),
});
export const grid = z.object({ plan: plan.nullable(), completeRoster: z.boolean() });
export type Result = z.infer<typeof result>;
export type Transcript = z.infer<typeof transcript>;
