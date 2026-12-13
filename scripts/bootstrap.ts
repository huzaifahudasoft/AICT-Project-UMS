import type { mongo } from 'mongoose';
import type { ServerEnv } from '@/lib/config/env';
import { runCommand } from '@/lib/db/operations';
import { migrate } from './migrate';
import { printAccess, seed } from './seed';
import { verify } from './verify';

export async function bootstrap(db: mongo.Db, env: ServerEnv) {
  await migrate(db, async (renew) => {
    await seed(db, env, renew);
    await verify(db);
  });
  printAccess(env);
}

await runCommand(import.meta, bootstrap);
