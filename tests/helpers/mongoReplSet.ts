import { randomUUID } from 'node:crypto';
import { ConnectionString } from 'mongodb-connection-string-url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { mongo } from 'mongoose';

export async function startMongoReplSet({ detached = false } = {}) {
  const external = process.env.MONGODB_TEST_URI;
  const server = external
    ? undefined
    : await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: 'wiredTiger', name: 'rs0', spawn: { detached } },
      });
  const source = external || server?.getUri();
  if (!source) throw new Error('A transaction-capable test server is required.');
  const url = new ConnectionString(source);
  if (url.username && !url.searchParams.has('authSource')) {
    url.searchParams.set('authSource', decodeURIComponent(url.pathname.slice(1)) || 'admin');
  }
  const client = new mongo.MongoClient(source);
  const disposable: mongo.Db[] = [];
  return {
    database() {
      // Never seed or clean the database named in an operator-supplied URI.
      const db = client.db(`atlas_test_${randomUUID()}`);
      disposable.push(db);
      url.pathname = `/${db.databaseName}`;
      return { db, uri: url.toString() };
    },
    async stop() {
      try {
        if (external) for (const db of disposable) await db.dropDatabase();
      } finally {
        await client.close();
        await server?.stop();
      }
    },
  };
}
