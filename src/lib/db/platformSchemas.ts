import {
  baseSchema,
  instant,
  integer,
  jsonObject,
  namedIndex,
  objectId,
  ref,
  text,
} from './baseSchema';

export const idempotencySchema = baseSchema('idempotency', {
  actorId: ref('users'),
  route: text,
  key: text,
  bodyHash: text,
  resultId: objectId,
  responseCode: integer(100, 599),
  safeResponse: jsonObject,
  expiresAt: instant,
});
namedIndex(idempotencySchema, { actorId: 1, route: 1, key: 1 }, { unique: true });
namedIndex(idempotencySchema, { expiresAt: 1 }, { expireAfterSeconds: 0 });

export const counterSchema = baseSchema('counters', { namespace: text, value: integer(0) });
namedIndex(counterSchema, { namespace: 1 }, { unique: true });

export const lockSchema = baseSchema('locks', {
  key: text,
  owner: String,
  leaseUntil: Date,
  serial: integer(0),
});
namedIndex(lockSchema, { key: 1 }, { unique: true });

export const migrationSchema = baseSchema('migrations', {
  versionCode: text,
  checksum: text,
  appliedAt: instant,
});
namedIndex(migrationSchema, { versionCode: 1 }, { unique: true });
