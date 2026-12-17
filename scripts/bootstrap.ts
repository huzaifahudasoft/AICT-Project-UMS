import { mongo } from 'mongoose';
import type { ServerEnv } from '@/lib/config/env';
import { collectionsByOwner } from '@/lib/db';
import { OperatorError, runCommand } from '@/lib/db/operations';
import { migrate } from './migrate';
import { printAccess, seed } from './seed';
import { verify } from './verify';

class BootstrapError extends OperatorError {}

export async function bootstrapStep<T>(
  step: 'migration' | 'seed' | 'verification',
  run: () => Promise<T>,
) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof BootstrapError) throw error;
    let reason = 'Check database configuration, permissions and replica-set health.';
    let collection = '';
    if (error instanceof OperatorError) reason = error.message;
    if (error instanceof mongo.MongoServerError) {
      if (error.code === 11000) reason = 'Duplicate key; reconcile duplicates before retrying.';
      const namespace: unknown = error.errorResponse.ns;
      if (typeof namespace === 'string') {
        const names: readonly string[] = Object.values(collectionsByOwner).flat();
        const match = names.find((name) => namespace === name || namespace.endsWith(`.${name}`));
        if (match) collection = ` (collection ${match})`;
      }
    }
    throw new BootstrapError(`Bootstrap ${step}${collection} failed. ${reason}`);
  }
}

export async function bootstrap(db: mongo.Db, env: ServerEnv) {
  await bootstrapStep('migration', () =>
    migrate(db, async (renew) => {
      await bootstrapStep('seed', () => seed(db, env, renew));
      await bootstrapStep('verification', () => verify(db));
    }),
  );
  printAccess(env);
}

await runCommand(import.meta, bootstrap);
