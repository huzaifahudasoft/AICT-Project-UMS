import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import { assertDbReady } from '@/lib/db/connection';
import { models as db } from '@/lib/db/modelRegistry';
import { log } from '@/lib/http/logger';
import { runOutboxBatch } from './batch';

const shutdown = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => {
    shutdown.abort();
  });
try {
  await assertDbReady();
  const requeue = process.argv.indexOf('--requeue');
  if (requeue !== -1) {
    const eventKey = process.argv[requeue + 1];
    if (!eventKey) throw new Error('Expected event key after --requeue');
    const result = await db.outbox.updateOne(
      { eventKey, state: 'DEAD' },
      {
        $set: { state: 'PENDING', attempts: 0, nextRunAt: new Date() },
        $unset: { lastErrorCode: 1, leaseUntil: 1, leaseOwner: 1 },
      },
    );
    log('info', 'outbox.requeue', { outcome: result.modifiedCount ? 'requeued' : 'not-found' });
  } else {
    const running = () => !shutdown.signal.aborted;
    while (running()) {
      const start = Date.now();
      const result = await runOutboxBatch();
      log('info', 'outbox.heartbeat', {
        durationMs: Date.now() - start,
        outcome: result.failed ? 'partial' : 'ready',
      });
      if (process.argv.includes('--once') || shutdown.signal.aborted) break;
      await delay(5000, undefined, { signal: shutdown.signal });
    }
  }
} catch {
  if (!shutdown.signal.aborted) {
    log('error', 'outbox.worker', { outcome: 'failed' });
    process.exitCode = 1;
  }
} finally {
  await mongoose.disconnect();
}
