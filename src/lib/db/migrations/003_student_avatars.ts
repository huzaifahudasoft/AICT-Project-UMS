import { isDeepStrictEqual } from 'node:util';
import { mongo } from 'mongoose';
import { avatarCollectionName } from '../modelRegistry';
import { OperatorError } from '../operations';

const validator = {
  $jsonSchema: {
    bsonType: 'object',
    additionalProperties: false,
    required: ['_id', 'contentType', 'data', 'updatedAt'],
    properties: {
      _id: { bsonType: 'objectId' },
      contentType: { enum: ['image/png', 'image/jpeg', 'image/webp'] },
      data: { bsonType: 'binData' },
      updatedAt: { bsonType: 'date' },
    },
  },
};

export async function verifyAvatars(db: mongo.Db) {
  const [info] = await db
    .listCollections({ name: avatarCollectionName }, { nameOnly: false })
    .toArray();
  const options = info?.options;
  if (
    !info ||
    info.type !== 'collection' ||
    options?.capped ||
    options?.collation ||
    (options?.validationLevel ?? 'strict') !== 'strict' ||
    (options?.validationAction ?? 'error') !== 'error' ||
    !isDeepStrictEqual(options?.validator, validator)
  )
    throw new OperatorError(
      'Incompatible definition: avatars. Back up the database and review the schema before retrying.',
    );
  const indexes = await db.collection(avatarCollectionName).indexes();
  if (!indexes.some((index) => index.name === '_id_' && index.key._id === 1))
    throw new OperatorError('Missing avatar owner index. Run db:migrate.');
}

export async function prepareAvatars(db: mongo.Db) {
  const existing = await db.listCollections({ name: avatarCollectionName }).hasNext();
  if (!existing) {
    try {
      await db.createCollection(avatarCollectionName, { validator });
    } catch (error) {
      if (!(error instanceof mongo.MongoServerError && error.code === 48)) throw error;
    }
  }
  await verifyAvatars(db);
}
