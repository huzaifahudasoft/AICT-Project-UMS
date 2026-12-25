'use client';

import { QueryClient, useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Check, CircleAlert, LoaderCircle, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { healthEnvelope } from '@/lib/http/health';
import { useTimeZone } from '@/lib/time/context';

const endpoint = '/api/v1/health';

async function checkHealth(signal: AbortSignal) {
  const response = await fetch(endpoint, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('Health check failed');
  const { data, meta } = healthEnvelope.parse(await response.json());
  return { service: data.service, status: response.status, requestId: meta.requestId };
}

export function Health() {
  const timeZone = useTimeZone();
  const campusClock = new Intl.DateTimeFormat('en-GB', { timeZone, timeStyle: 'medium' });
  const [client] = useState(() => new QueryClient());
  const { data, dataUpdatedAt, isFetching, isError, refetch } = useQuery(
    {
      queryKey: ['health'],
      queryFn: ({ signal }) => checkHealth(signal),
      networkMode: 'always',
      retry: false,
    },
    client,
  );
  const result = isError ? undefined : data;
  const Icon = isFetching ? LoaderCircle : isError ? CircleAlert : Check;

  return (
    <section id="status" className="mx-auto max-w-4xl px-4 py-8 sm:px-8 sm:py-16">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h2 className="text-[28px]/9 font-semibold tracking-tight">API health</h2>
        <button
          type="button"
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-action px-4 text-sm font-semibold text-on-action hover:opacity-90 disabled:cursor-wait"
          onClick={() => {
            void refetch();
          }}
          disabled={isFetching}
        >
          <RefreshCw aria-hidden="true" size={16} /> Refresh
        </button>
      </div>
      <section
        className="overflow-hidden rounded-xl border border-line bg-surface"
        aria-label="API health check"
      >
        <div className="relative flex min-h-36 items-center gap-4 px-5 sm:min-h-44 sm:px-8">
          <div
            className="campus-illustration absolute inset-y-3 right-6 hidden w-[42%] bg-action/60 md:block"
            aria-hidden="true"
          />
          <span
            className={`grid size-12 shrink-0 place-items-center rounded-full ${isError ? 'bg-danger/10 text-danger' : 'bg-action/10 text-action'}`}
          >
            <Icon
              aria-hidden="true"
              size={26}
              className={isFetching ? 'motion-safe:animate-spin' : ''}
            />
          </span>
          <div role="status" className="md:max-w-[40%]">
            <h3 className="text-xl font-semibold tracking-tight">
              {isFetching ? 'Checking API…' : isError ? 'Health check failed' : 'API is online'}
            </h3>
            <p className="mt-1 text-sm text-muted">
              {result
                ? `Last checked at ${campusClock.format(dataUpdatedAt)} ${timeZone === 'Asia/Karachi' ? 'PKT' : timeZone}`
                : isError
                  ? 'Refresh to try again.'
                  : 'Waiting for a response.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 border-y border-line bg-canvas/60 px-5 py-2 text-sm sm:px-8">
          <code className="flex items-center gap-2.5">
            <span className="rounded bg-action/10 px-2 py-1 text-xs font-bold text-action">
              GET
            </span>
            {endpoint}
          </code>
          <a
            className="inline-flex min-h-11 items-center gap-1 font-semibold text-action hover:underline print:hidden"
            href={endpoint}
            target="_blank"
            rel="noreferrer"
          >
            View JSON <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
        <dl className="divide-y divide-line px-5 py-2 text-sm sm:px-8">
          {[
            ['Service', result?.service],
            ['HTTP status', result?.status],
            ['Request ID', result?.requestId],
          ].map(([label, value]) => (
            <div key={label} className="grid gap-1 py-4 sm:grid-cols-[11rem_1fr]">
              <dt className="font-medium text-muted">{label}</dt>
              <dd className="font-mono text-[13px] break-all sm:text-sm">{value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      </section>
    </section>
  );
}
