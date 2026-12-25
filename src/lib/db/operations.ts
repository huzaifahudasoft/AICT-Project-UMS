import { fileURLToPath } from 'node:url';
import mongoose, { mongo, type ClientSession } from 'mongoose';
import { getEnv, type ServerEnv } from '@/lib/config/env';
import { assertDbReady } from './connection';
import type { CollectionName } from './index';
import { models } from './modelRegistry';

export class OperatorError extends Error {}

export async function runCommand(
  meta: ImportMeta,
  action: (db: mongo.Db, env: ServerEnv) => Promise<void>,
) {
  if (process.argv[1] !== fileURLToPath(meta.url)) return;
  try {
    const env = getEnv();
    await action(await assertDbReady(), env);
  } catch (error) {
    let message = 'Check the server configuration, database permissions and replica-set primary.';
    if (error instanceof Error && /^Invalid server configuration: [A-Z_, ]+$/.test(error.message)) {
      message = `${error.message}. Correct these environment variables and retry.`;
    }
    if (error instanceof OperatorError) message = error.message;
    if (error instanceof mongo.MongoServerError && error.code === 11000) {
      message = 'Duplicate key. Back up the database and reconcile duplicates before retrying.';
    }
    console.error(`Database operation failed. ${message}`);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

// Validate and cast on insert without Mongoose rewriting updatedAt on matched rows.
export async function insertOnly(
  db: mongo.Db,
  session: ClientSession,
  name: Exclude<CollectionName, 'qaAnswers'>,
  filter: mongo.Filter<mongo.Document>,
  fields: Record<string, unknown>,
) {
  const now = new Date();
  const doc = new models[name]({ ...fields, createdAt: now, updatedAt: now });
  await doc.validate();
  const result = await db
    .collection(name)
    .updateOne(filter, { $setOnInsert: doc.toObject() }, { session, upsert: true });
  return result.upsertedCount === 1;
}
