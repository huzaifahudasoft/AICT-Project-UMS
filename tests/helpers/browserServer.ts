import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mongoose from 'mongoose';
import { getEnv } from '@/lib/config/env';
import { assertDbReady } from '@/lib/db/connection';
import { bootstrap } from '../../scripts/bootstrap';
import { startMongoReplSet } from './mongoReplSet';

const root = process.cwd();
// Playwright signals the full web process group. Let the fixture stop MongoDB itself.
const server = await startMongoReplSet({ detached: true });
const volume = mkdtempSync(join(tmpdir(), 'atlas-browser-'));
try {
  Object.assign(process.env, {
    APP_ENV: 'test',
    DEMO_MODE: 'true',
    MONGODB_URI: server.database().uri,
    SESSION_SECRET: randomUUID(),
    BOOTSTRAP_ADMIN_EMAIL: '',
  });
  process.chdir(volume);
  const env = getEnv();
  await bootstrap(await assertDbReady(), env);
  await mongoose.disconnect();
  process.chdir(root);
  writeFileSync(join(volume, 'mongo-uri.json'), JSON.stringify(process.env.MONGODB_URI));
  console.log(`Browser fixtures: ${volume}`);
  const mode = process.env.ATLAS_BROWSER_PRODUCTION === '1' ? 'start' : 'dev';
  const app = spawn('npm', ['run', mode, '--', '--port', new URL(env.APP_ORIGIN).port], {
    stdio: 'inherit',
  });
  process.once('SIGTERM', () => {
    app.kill();
  });
  await once(app, 'exit');
} finally {
  process.chdir(root);
  rmSync(volume, { recursive: true, force: true });
  await mongoose.disconnect();
  await server.stop();
}
