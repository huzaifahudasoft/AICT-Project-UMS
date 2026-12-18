import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import bcrypt from 'bcryptjs';
import mongoose, { Types, type ClientSession, type mongo } from 'mongoose';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { assertDbReady } from '@/lib/db/connection';
import { collectionNames, modelRegistry, models } from '@/lib/db/modelRegistry';
import { withTransaction } from '@/lib/db/transaction';
import {
  allocateInstallmentsFifo,
  calculateAttendancePercentage,
  calculateGpa,
  roundHalfUp,
} from '@/lib/decimal';
import { parseCampusDate, utcToCampus } from '@/lib/time';
import { migrate } from '../../scripts/migrate';
import { verify, verifyData } from '../../scripts/verify';
import { startMongoReplSet } from '../helpers/mongoReplSet';

const folder = mkdtempSync(join(tmpdir(), 'atlas-boot-'));
const accessFile = join(folder, '.secrets/demo-access.json');
const lease = { key: 'db_migration_lease' };
let server: Awaited<ReturnType<typeof startMongoReplSet>>;
let db: mongo.Db;

function run(command: string, args: string[], env: Record<string, string>, cwd = process.cwd()) {
  return new Promise<{ status: number; stdout: string; stderr: string }>((done, reject) => {
    execFile(
      command,
      args,
      { env: { ...process.env, ...env }, cwd, timeout: 60_000 },
      (error, stdout, stderr) => {
        if (error && typeof error.code !== 'number')
          reject(new Error('Cannot run database CLI', { cause: error }));
        else done({ status: Number(error?.code ?? 0), stdout, stderr });
      },
    );
  });
}

function cli(task: 'migrate' | 'bootstrap' | 'seed' | 'verify', env: Record<string, string> = {}) {
  return run('npm', ['run', '--silent', `db:${task}`], env);
}

// Give the local CLI a disposable private volume, never the developer's .secrets directory.
async function boot(overrides: Record<string, string> = {}) {
  const result = await run(
    process.execPath,
    [
      '--import',
      import.meta.resolve('tsx'),
      '--conditions=react-server',
      resolve('scripts/bootstrap.ts'),
    ],
    {
      APP_ENV: 'local',
      DEMO_DEFAULT_PASSWORD: '',
      TSX_TSCONFIG_PATH: resolve('tsconfig.json'),
      ...overrides,
    },
    folder,
  );
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('http://localhost:3000');
  expect(result.stdout).toContain(
    overrides.APP_ENV === 'test' ? '.secrets/test-access.json' : '.secrets/demo-access.json',
  );
  return result.stdout;
}

beforeAll(async () => {
  server = await startMongoReplSet();
  vi.stubEnv('MONGODB_URI', server.database().uri);
  vi.stubEnv('SESSION_SECRET', randomUUID());
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('DEMO_MODE', 'true');
  vi.stubEnv('APP_ORIGIN', 'http://localhost:3000');
  vi.stubEnv('BOOTSTRAP_ADMIN_EMAIL', '');
  db = await assertDbReady();
  expect(await db.collections()).toHaveLength(0);
  const output = await boot();
  const passwords = z
    .record(z.email(), z.string())
    .parse(JSON.parse(readFileSync(accessFile, 'utf8')));
  expect(statSync(accessFile).mode & 0o777).toBe(0o600);
  expect(Object.keys(passwords)).toHaveLength(18);
  expect(Object.values(passwords).every((value) => value === 'Campus@2026')).toBe(true);
  expect(Object.values(passwords).some((password) => output.includes(password))).toBe(false);
  const admin = await models.users
    .findOne({ role: 'ADMIN', email: 'admin@example.test' })
    .select('+passwordHash')
    .orFail();
  expect(await bcrypt.compare(passwords[admin.email] ?? '', admin.passwordHash)).toBe(true);
}, 180_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
  await mongoose.disconnect();
  await server.stop();
});

async function snapshot() {
  return Promise.all(
    modelRegistry.map(async ({ collectionName, expectedIndexNames }) => {
      const collection = db.collection(collectionName);
      const indexes = (await collection.indexes()).map(({ name }) => name).sort();
      expect(indexes).toEqual(expect.arrayContaining(expectedIndexNames));
      const ids = await collection
        .find({}, { projection: { _id: 1 } })
        .sort({ _id: 1 })
        .map(({ _id }) => String(_id))
        .toArray();
      return { collectionName, indexes, ids };
    }),
  );
}

async function balances() {
  const receipts = await models.receipts.find({ reversedAt: null }).lean();
  const invoices = await models.invoices.find().sort({ voucherNo: 1 }).lean();
  return invoices.map(({ _id, installments }) => {
    const net = receipts
      .filter(({ invoiceId }) => invoiceId.equals(_id))
      .reduce((sum, row) => sum + row.amountMinor, 0);
    return allocateInstallmentsFifo(installments, net);
  });
}

it('T11: bootstraps an empty registry, then preserves every ID, edit, balance and index on restart', async () => {
  const collections = await db.listCollections({}, { nameOnly: false }).toArray();
  expect(collections.map(({ name }) => name).sort()).toEqual(
    [...collectionNames, 'avatars', 'datesheets'].toSorted(),
  );
  expect(collections).toHaveLength(37);
  expect(collections.every(({ options }) => options?.validator)).toBe(true);
  const before = await snapshot();
  expect(before.flatMap(({ indexes }) => indexes).filter((name) => name !== '_id_')).toHaveLength(
    61,
  );
  expect(
    Object.fromEntries(before.map(({ collectionName, ids }) => [collectionName, ids.length])),
  ).toMatchObject({
    users: 18,
    departments: 2,
    programs: 2,
    rooms: 3,
    terms: 2,
    windows: 2,
    staffGrants: 2,
    settings: 4,
    policies: 1,
    offerings: 5,
    enrollments: 16,
    slots: 4,
    meetings: 5,
    attendance: 44,
    results: 15,
    invoices: 3,
    receipts: 3,
    cases: 1,
    qaForms: 1,
    qaParticipation: 5,
    qaAnswers: 5,
    migrations: 4,
    counters: 2,
  });
  const ledger = await balances();
  expect(ledger).toMatchObject([
    { paymentStatus: 'PAID', balanceMinor: 0 },
    {
      paymentStatus: 'PARTIAL',
      netReceiptsMinor: 2_500_000,
      balanceMinor: 2_500_000,
      installments: [
        { amountMinor: 2_000_000, balanceMinor: 0 },
        { amountMinor: 3_000_000, balanceMinor: 2_500_000 },
      ],
    },
    { paymentStatus: 'UNPAID', balanceMinor: 5_000_000 },
  ]);
  const student = { email: 'student10@example.test' };
  const passwordHash = await bcrypt.hash(randomUUID(), 12);
  await models.users.updateOne(student, { $set: { fullName: 'Edited Name', passwordHash } });
  expect(await models.settings.findOne({ key: 'branding' })).toMatchObject({
    value: 'Campus Atlas',
  });
  await models.settings.updateOne({ key: 'branding' }, { $set: { value: 'Edited Campus' } });
  await models.counters.updateOne({ namespace: 'voucher' }, { $inc: { value: 5 } });
  const access = readFileSync(accessFile, 'utf8');
  const term = await models.terms.findOne({ status: 'ACTIVE' }).lean().orFail();
  await boot({ DEMO_DEFAULT_PASSWORD: randomUUID() });
  expect(await snapshot()).toEqual(before);
  expect(await balances()).toEqual(ledger);
  expect(await models.counters.findOne({ namespace: 'voucher' })).toMatchObject({ value: 5 });
  expect(await models.terms.findById(term._id).lean()).toEqual(term);
  const edited = await models.users.findOne(student).select('+passwordHash').lean().orFail();
  expect(edited.fullName).toBe('Edited Name');
  expect(edited.passwordHash === passwordHash).toBe(true);
  expect(readFileSync(accessFile, 'utf8') === access).toBe(true);
  expect(await models.settings.findOne({ key: 'branding' })).toMatchObject({
    value: 'Edited Campus',
  });
  const result = await cli('verify');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('37 collections, 62 named indexes');
}, 60_000);

it('seeds scoped identities, the SRS scale, first-boot windows, timetable and private feedback', async () => {
  const users = await models.users.find().select('+passwordHash').lean();
  expect(
    users.every(
      (user) => user.email.endsWith('@example.test') && bcrypt.getRounds(user.passwordHash) === 12,
    ),
  ).toBe(true);
  expect(
    users.filter(({ mustChangePassword }) => mustChangePassword).map(({ email }) => email),
  ).toEqual(['firstlogin@example.test']);
  expect(new Set(users.map((user) => user.passwordHash)).size).toBe(users.length);
  expect(users.filter(({ role }) => role === 'STUDENT')).toHaveLength(13);
  for (const [email, grants] of [
    ['staff.registrar@example.test', ['registry.read', 'calendar.draft', 'cases.triage']],
    ['staff.finance@example.test', ['finance.draft', 'finance.post']],
  ] as const) {
    const staff = await models.users.findOne({ role: 'STAFF', email }).orFail();
    expect(await models.staffGrants.findOne({ staffId: staff._id }).lean()).toMatchObject({
      departmentId: staff.departmentId,
      grants,
    });
  }
  const policy = await models.policies.findOne({ code: 'DEFAULT-2026', revision: 1 }).orFail();
  expect(policy).toMatchObject({ creditCap: 18, qaMinimum: 5 });
  expect(policy.threshold.toString()).toBe('75');
  expect(
    policy.bands.map(({ min, letter, points }) => [min.toString(), letter, points.toString()]),
  ).toEqual([
    ['85', 'A', '4.00'],
    ['80', 'A−', '3.70'],
    ['75', 'B+', '3.30'],
    ['71', 'B', '3.00'],
    ['68', 'B−', '2.70'],
    ['64', 'C+', '2.30'],
    ['60', 'C', '2.00'],
    ['50', 'D', '1.00'],
    ['0', 'F', '0.00'],
  ]);
  const term = await models.terms.findOne({ status: 'ACTIVE', code: 'SPRING-2026' }).orFail();
  expect(term.startDate).toBe(
    parseCampusDate(utcToCampus(term.createdAt).date).subtract({ days: 56 }).toString(),
  );
  for (const code of ['BSCS', 'BSEE']) {
    const program = await models.programs.findOne({ code, totalSemesters: 8 }).orFail();
    const window = await models.windows
      .findOne({ programId: program._id, termId: term._id })
      .orFail();
    expect(window.opensAt <= term.createdAt && term.createdAt < window.closesAt).toBe(
      code === 'BSCS',
    );
  }
  expect(await models.offerings.countDocuments({ termId: term._id })).toBe(4);
  expect(await models.offerings.countDocuments({ status: 'DRAFT' })).toBe(1);
  expect(await models.slots.countDocuments({ kind: 'CLASS' })).toBe(2);
  expect(await models.cases.countDocuments({ status: 'PENDING' })).toBe(1);
  expect(await models.qaForms.countDocuments({ closesAt: { $lt: term.createdAt } })).toBe(1);
  for (const answer of await models.qaAnswers.find().lean()) {
    expect(Object.keys(answer).sort()).toEqual(['_id', 'formId', 'ratings']);
    expect(z.uuidv4().safeParse(answer._id).success).toBe(true);
  }
});

it('derives 75% vs 60% risk and the 79 → B+ → 3.58 GPA / 3.36 CGPA example from records', async () => {
  const offering = await models.offerings.findOne({ capacity: 10, occupied: 9 }).orFail();
  for (const [login, display, alerts] of [
    ['student01', '75.00%', 0],
    ['student02', '60.00%', 1],
  ] as const) {
    const user = await models.users.findOne({ email: `${login}@example.test` }).orFail();
    const enrollment = await models.enrollments
      .findOne({ studentId: user._id, offeringId: offering._id })
      .orFail();
    const entries = await models.attendance.find({ enrollmentId: enrollment._id });
    const present = entries.filter(({ status }) => status === 'PRESENT').length;
    expect(calculateAttendancePercentage(present, entries.length).display).toBe(display);
    expect(
      await models.notifications.countDocuments({ userId: user._id, kind: 'ATTENDANCE_RISK' }),
    ).toBe(alerts);
    if (login !== 'student01') continue;
    const results = await models.results.find({ studentId: user._id, current: true });
    const worked = results.find(({ offeringId }) => offeringId.equals(offering._id));
    expect([worked?.total.toString(), worked?.letter, worked?.points.toString()]).toEqual([
      '79',
      'B+',
      '3.30',
    ]);
    const attempts = results.map(({ credits, points, termId }) => ({
      credits,
      points: points.toString(),
      termId,
    }));
    const term = calculateGpa(attempts.filter(({ termId }) => termId.equals(offering.termId)));
    const cumulative = calculateGpa(attempts);
    expect(term && roundHalfUp(term)).toBe('3.58');
    expect(cumulative && roundHalfUp(cumulative)).toBe('3.36');
  }
});

it('blocks concurrent migrations, releases after failure and reclaims only expired leases', async () => {
  const locks = db.collection('locks');
  await expect(
    migrate(db, async () => {
      const held = await locks.findOne(lease);
      await expect(migrate(db)).rejects.toThrow(/lease held/i);
      expect(await locks.findOne(lease)).toEqual(held);
      throw new Error('interrupted bootstrap');
    }),
  ).rejects.toThrow('interrupted bootstrap');
  expect(await locks.findOne(lease)).not.toHaveProperty('owner');
  await locks.updateOne(lease, { $set: { owner: 'expired', leaseUntil: new Date(0) } });
  await migrate(db);
  expect(await locks.findOne(lease)).not.toHaveProperty('leaseUntil');
});

it('refuses checksum drift before any writes, rejects incompatible TTL and restores missing indexes only', async () => {
  const history = await models.migrations.find().sort({ versionCode: 1 }).lean();
  expect(history.map(({ versionCode }) => versionCode)).toEqual([
    '001_init_collections_and_indexes',
    '002_init_counters_and_defaults',
    '003_student_avatars',
    '004_datesheets',
  ]);
  for (const record of history) {
    expect(record.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(record.appliedAt).toBeInstanceOf(Date);
  }
  const migration = await models.migrations.findOne().lean().orFail();
  const lock = await db.collection('locks').findOne(lease);
  await db
    .collection('migrations')
    .updateOne({ _id: migration._id }, { $set: { checksum: 'changed' } });
  try {
    await expect(migrate(db)).rejects.toThrow(/checksum mismatch.*restore/i);
    expect(await db.collection('locks').findOne(lease)).toEqual(lock);
  } finally {
    await db.collection('migrations').replaceOne({ _id: migration._id }, migration);
  }
  const sessions = db.collection('sessions');
  const name = 'idx_sessions_expiresAt';
  await sessions.createIndex({ lastSeenAt: 1 }, { name: 'operator_custom' }, {});
  await sessions.dropIndex(name);
  await expect(verify(db)).rejects.toThrow(/missing index/i);
  await sessions.createIndex({ expiresAt: 1 }, { name, expireAfterSeconds: 60 }, {});
  try {
    await expect(migrate(db)).rejects.toThrow(/incompatible definition/i);
  } finally {
    await sessions.dropIndex(name);
    await migrate(db);
  }
  expect(await sessions.indexExists('operator_custom')).toBe(true);
  await sessions.dropIndex('operator_custom');
  expect(await models.migrations.find().sort({ versionCode: 1 }).lean()).toEqual(history);
});

it('halts on duplicates without recording a step, then resumes after operator repair', async () => {
  const scratch = server.database();
  const env = { MONGODB_URI: scratch.uri };
  const rooms = scratch.db.collection('rooms');
  const fields = {
    code: 'A',
    capacity: 10,
    building: 'Main',
    status: 'ACTIVE',
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  await rooms.insertMany([{ ...fields }, { ...fields }]);
  const failed = await cli('migrate', env);
  expect(failed.status).toBe(1);
  expect(failed.stderr).toMatch(/duplicate key.*reconcile/i);
  expect(await rooms.countDocuments()).toBe(2);
  expect(await scratch.db.collection('migrations').countDocuments()).toBe(0);
  expect(await scratch.db.collection('locks').findOne(lease)).not.toHaveProperty('owner');
  await rooms.updateOne({}, { $set: { code: 'B' } });
  const resumed = await cli('migrate', env);
  expect(resumed.status, resumed.stderr).toBe(0);
  expect(await scratch.db.collection('migrations').countDocuments()).toBe(4);
  expect(await rooms.countDocuments()).toBe(2);
}, 30_000);

it('exits nonzero for an occupied-seat discrepancy without changing the roster', async () => {
  const offerings = db.collection('offerings');
  await offerings.updateOne({ capacity: 10 }, { $inc: { occupied: -1 } });
  try {
    const result = await cli('verify');
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/roster mismatch/i);
    expect(await offerings.findOne({ capacity: 10 })).toMatchObject({ occupied: 8 });
  } finally {
    await offerings.updateOne({ capacity: 10 }, { $inc: { occupied: 1 } });
  }
}, 30_000);

function verifyMutation(change: (session: ClientSession) => Promise<unknown>) {
  return withTransaction(async (session) => {
    await change(session);
    await verifyData(db, session);
  });
}

it('rejects excess unreversed receipts, inconsistent splits, participation gaps and hidden QA links', async () => {
  const receipts = db.collection('receipts');
  await expect(
    verifyMutation(async (session) => {
      await receipts.updateOne(
        {},
        { $set: { amountMinor: 5_000_001, reversedAt: new Date() } },
        { session },
      );
      await expect(verifyData(db, session)).resolves.toBeUndefined();
      await receipts.updateOne(
        { amountMinor: 5_000_001 },
        { $unset: { reversedAt: '' } },
        { session },
      );
    }),
  ).rejects.toThrow(/balance mismatch/i);
  await expect(
    verifyMutation((session) =>
      db
        .collection('invoices')
        .updateOne({}, { $inc: { 'installments.0.amountMinor': 1 } }, { session }),
    ),
  ).rejects.toThrow(/balance mismatch/i);
  await expect(
    verifyMutation((session) => db.collection('qaParticipation').deleteOne({}, { session })),
  ).rejects.toThrow(/QA counts differ/);
  const linked = { $set: { 'ratings.0.studentId': new Types.ObjectId() } };
  await expect(db.collection('qaAnswers').updateOne({}, linked)).rejects.toMatchObject({
    code: 121,
  });
  await expect(
    verifyMutation((session) =>
      db.collection('qaAnswers').updateOne({}, linked, { session, bypassDocumentValidation: true }),
    ),
  ).rejects.toThrow(/privacy violation/i);
  await verify(db);
});

it('uses the configured demo password only for new test fixtures and keeps it out of logs', async () => {
  const scratch = server.database();
  const password = randomUUID();
  const output = await boot({
    APP_ENV: 'test',
    MONGODB_URI: scratch.uri,
    DEMO_DEFAULT_PASSWORD: password,
  });
  expect(output.includes(password)).toBe(false);
  const file = join(folder, '.secrets/test-access.json');
  const entries = z.record(z.email(), z.string()).parse(JSON.parse(readFileSync(file, 'utf8')));
  expect(Object.keys(entries)).toHaveLength(18);
  expect(Object.values(entries).every((value) => value === password)).toBe(true);
  const user = await scratch.db
    .collection<{ passwordHash: string; email: string }>('users')
    .findOne({ email: 'student01@example.test' });
  expect(user && (await bcrypt.compare(password, user.passwordHash))).toBe(true);
}, 60_000);

it('rejects production demos and creates just one initial Admin with a single-use secret', async () => {
  const scratch = server.database();
  const env = {
    APP_ENV: 'production',
    BOOTSTRAP_ADMIN_EMAIL: 'ops@example.test',
    DEMO_DEFAULT_PASSWORD: 'Campus@2026',
    MONGODB_URI: scratch.uri,
    DEMO_MODE: 'false',
  };
  expect((await cli('bootstrap', { ...env, DEMO_MODE: 'true' })).status).toBe(1);
  expect((await cli('seed', env)).status).toBe(1);
  expect(await scratch.db.collections()).toHaveLength(0);
  const first = await cli('bootstrap', env);
  expect(first.status, first.stderr).toBe(0);
  const secret = /one-time password: (\S+)/.exec(first.stdout)?.[1];
  if (!secret) throw new Error('Missing initial access');
  expect(secret.length).toBeGreaterThanOrEqual(32);
  expect(secret === env.DEMO_DEFAULT_PASSWORD).toBe(false);
  const users = scratch.db.collection<{
    email: string;
    role: string;
    passwordHash: string;
    mustChangePassword: boolean;
  }>('users');
  const admin = await users.findOne({
    email: env.BOOTSTRAP_ADMIN_EMAIL,
    role: 'ADMIN',
    mustChangePassword: true,
  });
  if (!admin) throw new Error('Missing initial Admin');
  expect(await bcrypt.compare(secret, admin.passwordHash)).toBe(true);
  const next = await cli('bootstrap', env);
  expect(next.status, next.stderr).toBe(0);
  expect(next.stdout.includes('one-time password')).toBe(false);
  expect(await users.countDocuments()).toBe(1);
  expect((await users.findOne())?.passwordHash === admin.passwordHash).toBe(true);
}, 60_000);

it('reports safe bootstrap step and known collection context without raw database details', async () => {
  const { bootstrapStep } = await import('../../scripts/bootstrap');
  const { MongoServerError } = await import('mongodb');
  const error = new MongoServerError({
    message: 'mongodb://private-host/private token=secret document=private',
    code: 11000,
    ns: 'atlas.meetings',
  });
  await expect(bootstrapStep('seed', () => Promise.reject(error))).rejects.toThrow(
    'Bootstrap seed (collection meetings) failed. Duplicate key; reconcile duplicates before retrying.',
  );
  try {
    await bootstrapStep('migration', () => bootstrapStep('seed', () => Promise.reject(error)));
  } catch (caught) {
    expect(String(caught)).not.toMatch(/private|secret|mongodb:\/\//);
    expect(String(caught)).toContain('Bootstrap seed');
    expect(String(caught)).not.toContain('Bootstrap migration');
  }
});

it('upgrades a pre-avatar database without changing existing records and remains idempotent', async () => {
  const users = await models.users.find({}, '_id').sort({ _id: 1 }).lean();
  await db.collection('avatars').drop();
  await db.collection('datesheets').drop();
  await models.migrations.deleteMany({
    versionCode: { $in: ['003_student_avatars', '004_datesheets'] },
  });
  const result = await cli('migrate');
  expect(result.status, result.stderr).toBe(0);
  await verify(db);
  expect(await models.users.find({}, '_id').sort({ _id: 1 }).lean()).toEqual(users);
  const second = await cli('migrate');
  expect(second.status, second.stderr).toBe(0);
  expect(await db.collection('avatars').countDocuments()).toBe(0);
}, 30000);

it('upgrades a pre-datesheet database without altering existing validators', async () => {
  const before = await db.listCollections({}, { nameOnly: false }).toArray();
  await db.collection('datesheets').drop();
  await models.migrations.deleteOne({ versionCode: '004_datesheets' });
  const result = await cli('migrate');
  expect(result.status, result.stderr).toBe(0);
  await verify(db);
  const after = await db.listCollections({}, { nameOnly: false }).toArray();
  for (const item of before.filter((entry) => entry.name !== 'datesheets'))
    expect(after.find((entry) => entry.name === item.name)?.options?.validator).toEqual(
      item.options?.validator,
    );
  expect((await cli('migrate')).status).toBe(0);
}, 30000);
