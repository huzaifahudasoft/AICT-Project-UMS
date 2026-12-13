import { containsPrivateConfig, logLevels, type ServerEnv } from '@/lib/config/env';

function scalar(value: unknown) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && !containsPrivateConfig(value)) return value;
}

export function log(
  level: ServerEnv['LOG_LEVEL'],
  event: string,
  context: Record<string, unknown> = {},
): void {
  const minimum = logLevels.findIndex((value) => value === (process.env.LOG_LEVEL ?? 'info'));
  if (logLevels.indexOf(level) < minimum) return;

  const record = {
    time: new Date().toISOString(),
    level,
    event: scalar(event),
    requestId: scalar(context.requestId),
    durationMs: scalar(context.durationMs),
    outcome: scalar(context.outcome),
    status: scalar(context.status),
    code: scalar(context.code),
    migrations: scalar(context.migrations),
  };
  console[level](JSON.stringify(record));
}
