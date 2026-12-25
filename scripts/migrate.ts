import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mongo, type ClientSession } from 'mongoose';
import { syncSchema } from '@/lib/db/migrations/001_init_collections_and_indexes';
import { initDefaults, verifyDefaults } from '@/lib/db/migrations/002_init_counters_and_defaults';
import { prepareAvatars, verifyAvatars } from '@/lib/db/migrations/003_student_avatars';
import { prepareDatesheets, verifyDatesheets } from '@/lib/db/migrations/004_datesheets';
import { insertOnly, OperatorError, runCommand } from '@/lib/db/operations';
import { withTransaction } from '@/lib/db/transaction';

type Migration = {
  versionCode: string;
  prepare?: (db: mongo.Db) => Promise<void>;
  apply?: (db: mongo.Db, session: ClientSession) => Promise<void>;
  verify: (db: mongo.Db, session: ClientSession) => Promise<void>;
};

function migration(step: Migration) {
  const source = new URL(`../src/lib/db/migrations/${step.versionCode}.ts`, import.meta.url);
  const checksum = createHash('sha256')
    .update(readFileSync(source, 'utf8').replaceAll('\r\n', '\n'))
    .digest('hex');
  return { ...step, checksum };
}

const steps = [
  migration({
    versionCode: '001_init_collections_and_indexes',
    prepare: (db) => syncSchema(db, 'apply'),
    verify: (db) => syncSchema(db, 'verify'),
  }),
  migration({
    versionCode: '002_init_counters_and_defaults',
    apply: initDefaults,
    verify: verifyDefaults,
  }),
  migration({
    versionCode: '003_student_avatars',
    prepare: prepareAvatars,
    verify: verifyAvatars,
  }),
  migration({
    versionCode: '004_datesheets',
    prepare: prepareDatesheets,
    verify: verifyDatesheets,
  }),
];

export async function checkHistory(db: mongo.Db, complete = true) {
  const records = await db.collection('migrations').find().sort({ versionCode: 1 }).toArray();
  for (const [index, record] of records.entries()) {
    const step = steps[index];
    if (!step || record.versionCode !== step.versionCode || !(record.appliedAt instanceof Date)) {
      throw new OperatorError(
        'Unexpected migration history. Use the matching release or restore a verified backup; do not downgrade.',
      );
    }
    if (record.checksum !== step.checksum) {
      throw new OperatorError(
        `Checksum mismatch for ${step.versionCode}. Restore the original migration and put changes in a new version.`,
      );
    }
  }
  if (complete && records.length !== steps.length)
    throw new OperatorError('Missing migrations. Run db:migrate.');
  return records.length;
}

const key = 'db_migration_lease';
const writeConcern = new mongo.WriteConcern('majority');
const leaseEnd = (now: Date) => new Date(now.getTime() + 120_000);
export type RenewLease = (session: ClientSession) => Promise<void>;

async function acquire(db: mongo.Db) {
  // The unique key must exist before concurrent first boots can race to upsert the lease.
  await syncSchema(db, 'locks');
  const locks = db.collection('locks');
  const owner = randomUUID();
  const now = new Date();
  try {
    await locks.updateOne(
      { key, $or: [{ owner: null, leaseUntil: null }, { leaseUntil: { $lt: now } }] },
      {
        $setOnInsert: { createdAt: now, version: 1 },
        $set: { owner, leaseUntil: leaseEnd(now), updatedAt: now },
        $inc: { serial: 1 },
      },
      { upsert: true, writeConcern },
    );
  } catch (error) {
    if (error instanceof mongo.MongoServerError && error.code === 11000) {
      throw new OperatorError(
        'Migration lease held. Wait for the owner to finish or its lease to expire.',
      );
    }
    throw error;
  }
  return {
    renew: async (session: ClientSession) => {
      const at = new Date();
      const result = await locks.updateOne(
        { key, owner, leaseUntil: { $gte: at } },
        { $set: { leaseUntil: leaseEnd(at), updatedAt: at } },
        { session },
      );
      if (!result.matchedCount)
        throw new OperatorError('Migration lease lost. Check the active owner and retry.');
    },
    async release() {
      await locks.updateOne(
        { key, owner },
        { $unset: { owner: '', leaseUntil: '' }, $set: { updatedAt: new Date() } },
        { writeConcern },
      );
    },
  };
}

export async function migrate(db: mongo.Db, after?: (renew: RenewLease) => Promise<void>) {
  await checkHistory(db, false);
  const lease = await acquire(db);
  try {
    const completed = await checkHistory(db, false);
    for (const [index, step] of steps.entries()) {
      const { versionCode, checksum } = step;
      const pending = index >= completed;
      await step.prepare?.(db);
      await withTransaction(async (session) => {
        await lease.renew(session);
        if (pending) await step.apply?.(db, session);
        await step.verify(db, session);
        if (pending) {
          await insertOnly(
            db,
            session,
            'migrations',
            { versionCode },
            { versionCode, checksum, appliedAt: new Date() },
          );
        }
      });
    }
    await after?.(lease.renew);
  } finally {
    await lease.release();
  }
}

await runCommand(import.meta, async (db) => {
  await migrate(db);
  console.log(`Verified ${String(steps.length)} migrations.`);
});
