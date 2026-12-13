import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import { assertDbReady } from '@/lib/db/connection';
import { log } from '@/lib/http/logger';

const shutdown = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => {
    shutdown.abort();
  });

try {
  while (!shutdown.signal.aborted) {
    const start = Date.now();
    await assertDbReady();
    log('info', 'outbox.heartbeat', { durationMs: Date.now() - start, outcome: 'ready' });
    await delay(30_000, undefined, { signal: shutdown.signal });
  }
} catch {
  if (!shutdown.signal.aborted) {
    log('error', 'outbox.heartbeat', { outcome: 'failed' });
    process.exitCode = 1;
  }
} finally {
  await mongoose.disconnect();
}
