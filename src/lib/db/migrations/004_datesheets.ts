import { isDeepStrictEqual } from 'node:util';
import { mongo } from 'mongoose';
import { datesheetCollectionName } from '../modelRegistry';
import { OperatorError } from '../operations';

const validator = {
  $jsonSchema: {
    bsonType: 'object',
    additionalProperties: false,
    required: [
      '_id',
      'termId',
      'filename',
      'contentType',
      'sizeBytes',
      'uploadedBy',
      'uploadedAt',
      'checksum',
      'data',
    ],
    properties: {
      _id: { bsonType: 'objectId' },
      termId: { bsonType: 'objectId' },
      filename: { bsonType: 'string', minLength: 1, maxLength: 120, pattern: '^[A-Za-z0-9._-]+$' },
      contentType: { enum: ['application/pdf', 'image/png', 'image/jpeg'] },
      sizeBytes: { bsonType: 'int', minimum: 1, maximum: 8388608 },
      uploadedBy: { bsonType: 'objectId' },
      uploadedAt: { bsonType: 'date' },
      checksum: { bsonType: 'string', pattern: '^[0-9a-f]{64}$' },
      data: { bsonType: 'binData' },
    },
  },
};
const indexName = 'datesheets_termId_unique';
export async function verifyDatesheets(db: mongo.Db) {
  const [info] = await db
    .listCollections({ name: datesheetCollectionName }, { nameOnly: false })
    .toArray();
  const opts = info?.options;
  if (
    !info ||
    info.type !== 'collection' ||
    opts?.capped ||
    opts?.collation ||
    (opts?.validationLevel ?? 'strict') !== 'strict' ||
    (opts?.validationAction ?? 'error') !== 'error' ||
    !isDeepStrictEqual(opts?.validator, validator)
  )
    throw new OperatorError(
      'Incompatible definition: datesheets. Back up the database and review the schema before retrying.',
    );
  const index = (await db.collection(datesheetCollectionName).indexes()).find(
    (item) => item.name === indexName,
  );
  if (
    !index ||
    !isDeepStrictEqual(index.key, { termId: 1 }) ||
    !index.unique ||
    index.sparse ||
    index.hidden ||
    index.collation ||
    index.partialFilterExpression
  )
    throw new OperatorError(
      'Missing or incompatible datesheets term index. Review the database before retrying.',
    );
}
export async function prepareDatesheets(db: mongo.Db) {
  if (!(await db.listCollections({ name: datesheetCollectionName }).hasNext())) {
    try {
      await db.createCollection(datesheetCollectionName, { validator });
    } catch (error) {
      if (!(error instanceof mongo.MongoServerError && error.code === 48)) throw error;
    }
  }
  const collection = db.collection(datesheetCollectionName);
  const indexes = await collection.indexes();
  if (!indexes.some((index) => index.name === indexName))
    await collection.createIndex({ termId: 1 }, { name: indexName, unique: true }, {});
  await verifyDatesheets(db);
}
