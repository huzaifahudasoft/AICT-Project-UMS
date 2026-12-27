import 'server-only';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { ConnectionString } from 'mongodb-connection-string-url';
import { z } from 'zod';
import { resolveTimeZone } from './timezone';

export const logLevels = ['debug', 'info', 'warn', 'error'] as const;

const schema = z
  .object({
    APP_ENV: z.enum(['local', 'test', 'production']),
    DEMO_MODE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    MONGODB_URI: z.string().refine((uri) => {
      try {
        return new ConnectionString(uri).hosts.length > 0;
      } catch {
        return false;
      }
    }),
    APP_ORIGIN: z.string().refine((value) => {
      const url = URL.parse(value);
      return (
        url?.origin === value &&
        (url.protocol === 'https:' ||
          (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
      );
    }),
    SESSION_SECRET: z.string().trim().min(32),
    ADMIN_SETUP_SECRET: z.string().optional(),
    BOOTSTRAP_ADMIN_EMAIL: z.preprocess(
      (email) => (email === '' ? undefined : email),
      z.email().toLowerCase().optional(),
    ),
    LOG_LEVEL: z.enum(logLevels).default('info'),
    TZ: z.string(),
  })
  .refine((env) => env.APP_ENV !== 'production' || !env.DEMO_MODE, { path: ['DEMO_MODE'] })
  .refine((env) => env.APP_ENV !== 'production' || Boolean(env.BOOTSTRAP_ADMIN_EMAIL), {
    path: ['BOOTSTRAP_ADMIN_EMAIL'],
  });

export type ServerEnv = Readonly<z.infer<typeof schema>>;

export function parseEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = schema.safeParse({ ...source, TZ: resolveTimeZone(source) });
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.'));
    throw new Error(`Invalid server configuration: ${fields.join(', ')}`);
  }
  return Object.freeze(
    Object.defineProperties(result.data, {
      SESSION_SECRET: { enumerable: false },
      ADMIN_SETUP_SECRET: { enumerable: false },
      MONGODB_URI: { enumerable: false },
    }),
  );
}

let cached: ServerEnv | undefined;

export function containsPrivateConfig(value: string): boolean {
  const secret = cached?.SESSION_SECRET ?? process.env.SESSION_SECRET?.trim();
  const setupSecret = cached?.ADMIN_SETUP_SECRET ?? process.env.ADMIN_SETUP_SECRET;
  return (
    /mongodb(?:\+srv)?:\/\//i.test(value) ||
    Boolean(secret && value.includes(secret)) ||
    Boolean(setupSecret?.trim() && value.includes(setupSecret))
  );
}

export function getEnv(): ServerEnv {
  if (cached) return cached;
  const source = { ...process.env };
  const localDemo =
    source.APP_ENV === 'local' && source.DEMO_MODE === 'true' && !source.SESSION_SECRET;
  const file = '.secrets/session';
  const create = localDemo && !existsSync(file);
  if (localDemo)
    source.SESSION_SECRET = create ? randomBytes(32).toString('hex') : readFileSync(file, 'utf8');
  const env = parseEnv(source);
  if (create) {
    mkdirSync('.secrets', { recursive: true, mode: 0o700 });
    writeFileSync(file, env.SESSION_SECRET, { flag: 'wx', mode: 0o600 });
  }
  cached = env;
  return env;
}
