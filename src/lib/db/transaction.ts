import { randomInt } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { mongo, type ClientSession } from 'mongoose';
import { AppError } from '@/lib/http/errors';
import { connectDb } from './connection';

const maxAttempts = 3;

export async function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const connection = await connectDb();
  const session = await connection.startSession();
  let pending: { value: T; uncertain?: mongo.MongoError } | undefined;
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        if (!pending) {
          session.startTransaction({
            readConcern: { level: 'snapshot' },
            writeConcern: new mongo.WriteConcern('majority'),
          });
          pending = { value: await fn(session) };
        }
        await session.commitTransaction();
        return pending.value;
      } catch (error) {
        // An uncertain commit retries the same commit, never the business operation.
        const driverError = error instanceof mongo.MongoError ? error : undefined;
        if (pending && driverError?.hasErrorLabel('UnknownTransactionCommitResult')) {
          if (attempt >= maxAttempts) throw driverError;
          pending.uncertain = driverError;
        } else {
          if (pending?.uncertain) throw pending.uncertain;
          if (session.inTransaction()) await session.abortTransaction();
          if (!driverError?.hasErrorLabel('TransientTransactionError')) throw error;
          if (attempt >= maxAttempts) {
            throw new AppError(
              'CONFLICT',
              'Concurrent changes prevented this update. Please retry.',
            );
          }
          pending = undefined;
        }
        await delay(randomInt(10, 25 * 2 ** attempt));
      }
    }
  } finally {
    await session.endSession();
  }
}
