import { z } from 'zod';
export const notice = z.object({
  id: z.string(),
  authorId: z.string(),
  title: z.string(),
  body: z.string(),
  audience: z.enum(['ALL', 'ROLE', 'DEPARTMENT', 'PROGRAM', 'OFFERING']),
  targetId: z.string().nullable(),
  targetRole: z.string().nullable(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'WITHDRAWN']),
  expiresAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  version: z.number(),
  createdAt: z.string(),
});
export type Notice = z.infer<typeof notice>;
export const inbox = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      title: z.string(),
      createdAt: z.string(),
      readAt: z.string().nullable(),
    }),
  ),
  total: z.number(),
  unreadCount: z.number(),
  page: z.number(),
  pageSize: z.number(),
});
export const date = (value: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value));
