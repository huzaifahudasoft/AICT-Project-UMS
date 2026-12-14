'use client';

import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { api, type BrowserSession } from '@/lib/auth/client';
import { useAccount } from './shell';

export const pageOf = <T>(row: z.ZodType<T>) =>
  z.object({
    data: row.array(),
    meta: z.object({
      page: z.int().positive(),
      pageSize: z.int().positive(),
      total: z.int().nonnegative(),
    }),
  });

export async function allPages<T>(
  resource: string,
  row: z.ZodType<T>,
  auth: BrowserSession,
  signal: AbortSignal,
) {
  const items: T[] = [];
  const schema = pageOf(row);
  const endpoint = resource + (resource.includes('?') ? '&' : '?');
  for (let page = 1; ; page++) {
    const { data, meta } = await api(`${endpoint}pageSize=100&page=${String(page)}`, schema, {
      auth,
      signal,
    });
    items.push(...data);
    if (meta.page * meta.pageSize >= meta.total) return items;
  }
}

export function useOptions<T>(resource: string, row: z.ZodType<T>, enabled = true) {
  const { user, auth } = useAccount();
  return useQuery({
    queryKey: ['catalog', user.id, user.role, resource, 'options', user.departmentId],
    enabled,
    queryFn: ({ signal }) => allPages(resource, row, auth, signal),
  });
}
