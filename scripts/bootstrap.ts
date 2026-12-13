import mongoose from 'mongoose';
import { assertDbReady } from '@/lib/db/connection';
import { withTransaction } from '@/lib/db/transaction';
import { log } from '@/lib/http/logger';

const started = Date.now();
try {
  const db = await assertDbReady();
  const migrations = await withTransaction((session) =>
    db.collection('migrations').countDocuments({}, { session }),
  );
  log('info', 'bootstrap.transaction', {
    outcome: 'ready',
    migrations,
    durationMs: Date.now() - started,
  });
} catch {
  log('error', 'bootstrap.transaction', { outcome: 'failed' });
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
