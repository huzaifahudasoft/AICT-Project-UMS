import mongoose, { mongo } from 'mongoose';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { assertDbReady, connectDb } from '@/lib/db/connection';
import { withTransaction } from '@/lib/db/transaction';

vi.mock('@/lib/config/env', () => ({
  getEnv: () => ({
    APP_ENV: 'production',
    MONGODB_URI: 'mongodb://mongo:27017/atlas?replicaSet=rs0',
  }),
}));

const client = new mongo.MongoClient('mongodb://mongo:27017/atlas');
const db = client.db();
const instance = new mongoose.Mongoose();
Object.assign(instance.connection, { db });

beforeEach(() => {
  vi.spyOn(mongoose, 'connect').mockResolvedValue(instance);
});

afterEach(() => {
  instance.connection.emit('close');
});

function sessionForTest() {
  const session = client.startSession();
  vi.spyOn(instance.connection, 'startSession').mockResolvedValue(session);
  return {
    endSession: vi.spyOn(session, 'endSession'),
    abortTransaction: vi.spyOn(session, 'abortTransaction'),
    commitTransaction: vi.spyOn(session, 'commitTransaction'),
  };
}

function labelled(label: string) {
  const error = new mongo.MongoError('transaction failed');
  error.addErrorLabel(label);
  return error;
}

it('shares pending connections, clears failed attempts and disables production autoIndex', async () => {
  vi.mocked(mongoose.connect).mockRejectedValueOnce(new Error('driver details'));
  await expect(connectDb()).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
  const first = connectDb();
  expect(connectDb()).toBe(first);
  await expect(first).resolves.toBe(instance.connection);
  expect(mongoose.connect).toHaveBeenCalledTimes(2);
  expect(mongoose.connect).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ autoIndex: false }),
  );
});

it('requires a responding replica-set primary, not merely a successful ping', async () => {
  const command = vi.spyOn(db, 'command');
  for (const hello of [{ isWritablePrimary: false, setName: 'rs0' }, { isWritablePrimary: true }]) {
    command.mockResolvedValueOnce({ ok: 1 }).mockResolvedValueOnce(hello);
    await expect(assertDbReady()).rejects.toMatchObject({ status: 503 });
  }
  command
    .mockResolvedValueOnce({ ok: 1 })
    .mockResolvedValueOnce({ isWritablePrimary: true, setName: 'rs0' });
  await expect(assertDbReady()).resolves.toBe(db);
  expect(command).toHaveBeenCalledWith({ ping: 1 });
  expect(command).toHaveBeenCalledWith({ hello: 1 });
});

it('restarts transient transactions and closes the session', async () => {
  const session = sessionForTest();
  const fn = vi
    .fn<() => Promise<number>>()
    .mockRejectedValueOnce(labelled('TransientTransactionError'))
    .mockResolvedValue(42);
  await expect(withTransaction(fn)).resolves.toBe(42);
  expect(fn).toHaveBeenCalledTimes(2);
  expect(session.abortTransaction).toHaveBeenCalledOnce();
  expect(session.endSession).toHaveBeenCalledOnce();
});

it('retries an unknown commit without replaying the callback, even for void results', async () => {
  const session = sessionForTest();
  const commit = session.commitTransaction.mockRejectedValueOnce(
    labelled('UnknownTransactionCommitResult'),
  );
  const fn = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  await withTransaction(fn);
  expect(fn).toHaveBeenCalledOnce();
  expect(commit).toHaveBeenCalledTimes(2);
  expect(session.abortTransaction).not.toHaveBeenCalled();
  expect(session.endSession).toHaveBeenCalledOnce();
});

it('bounds body and commit retries to three attempts in total', async () => {
  const session = sessionForTest();
  const uncertain = labelled('UnknownTransactionCommitResult');
  const commit = session.commitTransaction.mockRejectedValue(uncertain);
  const fn = vi
    .fn<() => Promise<number>>()
    .mockRejectedValueOnce(labelled('TransientTransactionError'))
    .mockResolvedValue(42);
  await expect(withTransaction(fn)).rejects.toBe(uncertain);
  expect(fn).toHaveBeenCalledTimes(2);
  expect(commit).toHaveBeenCalledTimes(2);
  expect(session.endSession).toHaveBeenCalledOnce();
});

it('does not replay an uncertain write when a later commit attempt changes labels', async () => {
  const session = sessionForTest();
  const uncertain = labelled('UnknownTransactionCommitResult');
  session.commitTransaction
    .mockRejectedValueOnce(uncertain)
    .mockRejectedValueOnce(labelled('TransientTransactionError'));
  const fn = vi.fn<() => Promise<number>>().mockResolvedValue(42);
  await expect(withTransaction(fn)).rejects.toBe(uncertain);
  expect(fn).toHaveBeenCalledOnce();
  expect(session.endSession).toHaveBeenCalledOnce();
});

it('reports a conflict after three transient transaction failures', async () => {
  const session = sessionForTest();
  const fn = vi.fn<() => Promise<never>>().mockRejectedValue(labelled('TransientTransactionError'));
  await expect(withTransaction(fn)).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });
  expect(fn).toHaveBeenCalledTimes(3);
  expect(session.abortTransaction).toHaveBeenCalledTimes(3);
  expect(session.endSession).toHaveBeenCalledOnce();
});

it('aborts a non-retryable failure once and preserves the original error', async () => {
  const session = sessionForTest();
  const failure = new Error('rejected');
  const fn = vi.fn<() => Promise<never>>().mockRejectedValue(failure);
  await expect(withTransaction(fn)).rejects.toBe(failure);
  expect(fn).toHaveBeenCalledOnce();
  expect(session.abortTransaction).toHaveBeenCalledOnce();
  expect(session.endSession).toHaveBeenCalledOnce();
});
