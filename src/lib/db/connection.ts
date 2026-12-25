import mongoose, { type Connection, type mongo } from 'mongoose';
import { getEnv } from '@/lib/config/env';
import { AppError } from '@/lib/http/errors';

const cache = globalThis as typeof globalThis & { campusAtlasDb?: Promise<Connection> };

function clearConnection() {
  delete cache.campusAtlasDb;
}

export function connectDb(): Promise<Connection> {
  if (cache.campusAtlasDb) return cache.campusAtlasDb;
  const { APP_ENV, MONGODB_URI } = getEnv();
  cache.campusAtlasDb = mongoose
    .connect(MONGODB_URI, {
      autoIndex: APP_ENV !== 'production',
      autoCreate: false,
      bufferCommands: false,
      serverSelectionTimeoutMS: 5000,
    })
    .then(({ connection }) => {
      connection.once('close', clearConnection);
      return connection;
    })
    .catch(() => {
      clearConnection();
      throw new AppError('SERVICE_UNAVAILABLE');
    });
  return cache.campusAtlasDb;
}

export async function assertDbReady(): Promise<mongo.Db> {
  const { db } = await connectDb();
  if (!db) throw new AppError('SERVICE_UNAVAILABLE');
  try {
    const ping = await db.command({ ping: 1 });
    const hello = await db.command({ hello: 1 });
    if (ping.ok === 1 && hello.isWritablePrimary === true && hello.setName) return db;
  } catch {
    throw new AppError('SERVICE_UNAVAILABLE');
  }
  throw new AppError('SERVICE_UNAVAILABLE');
}
