import { isDeepStrictEqual } from 'node:util';
import { mongo } from 'mongoose';
import { modelRegistry } from '../modelRegistry';
import { OperatorError } from '../operations';

type Rule = {
  [key: string]: unknown;
  properties?: Record<string, Rule>;
  items?: Rule;
  required?: string[];
};

function strict(rule: Rule) {
  if (rule.properties) {
    rule.additionalProperties = false;
    for (const child of Object.values(rule.properties)) strict(child);
  }
  if (rule.items) {
    if (rule.items.properties) {
      rule.minItems = 1;
      rule.items.bsonType = 'object';
    }
    strict(rule.items);
  }
  if (
    rule.bsonType === 'number' ||
    (Array.isArray(rule.bsonType) && rule.bsonType.includes('number'))
  ) {
    rule.multipleOf = 1;
    rule.maximum = Number.MAX_SAFE_INTEGER;
  }
}

export const definitions = modelRegistry.map(({ collectionName, model }) => {
  const schema: Rule = model.schema.toJSONSchema({ useBsonType: true });
  const fields = schema.properties;
  if (!fields) throw new OperatorError(`Missing schema for ${collectionName}.`);
  schema.bsonType = 'object';
  strict(schema);
  if (collectionName === 'qaAnswers') {
    fields._id = {
      bsonType: 'string',
      pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
    };
    const rating = fields.ratings?.items?.properties?.value;
    if (!rating) throw new OperatorError('Missing QA rating definition.');
    rating.minimum = 1;
    rating.maximum = 5;
  } else {
    schema.required = [...(schema.required ?? []), 'createdAt', 'updatedAt'];
    fields.createdAt = fields.updatedAt = { bsonType: 'date' };
    fields.version = { bsonType: 'number', multipleOf: 1, minimum: 1 };
  }
  if (collectionName === 'users') {
    schema.anyOf = [
      { properties: { role: { not: { enum: ['STUDENT'] } } } },
      {
        required: ['programId', 'semesterNo'],
        properties: {
          programId: { bsonType: 'objectId' },
          semesterNo: { bsonType: 'number', minimum: 1 },
        },
      },
    ];
  }
  if (collectionName === 'slots') {
    schema.oneOf = [
      {
        required: ['weekday'],
        not: { required: ['date'] },
        properties: {
          kind: { enum: ['CLASS'] },
          weekday: { bsonType: 'number', minimum: 1, maximum: 7 },
        },
      },
      {
        required: ['date'],
        not: { required: ['weekday'] },
        properties: { kind: { enum: ['MIDTERM', 'FINAL'] }, date: { bsonType: 'string' } },
      },
    ];
  }
  const indexes = model.schema.indexes().map(([key, options]) => {
    const { name, unique, partialFilterExpression, expireAfterSeconds } = options;
    if (!name) throw new OperatorError(`Missing index name for ${collectionName}.`);
    return {
      name,
      key: key as Record<string, 1 | -1>,
      ...(unique && { unique: true }),
      ...(partialFilterExpression && { partialFilterExpression }),
      ...(expireAfterSeconds !== undefined && { expireAfterSeconds }),
    };
  });
  return { name: collectionName, validator: { $jsonSchema: schema }, indexes };
});

function incompatible(name: string): never {
  throw new OperatorError(
    `Incompatible definition: ${name}. Back up the database and review the schema before retrying.`,
  );
}

export async function syncSchema(db: mongo.Db, mode: 'locks' | 'apply' | 'verify'): Promise<void> {
  const existing = await db.listCollections({}, { nameOnly: false }).toArray();
  for (const { name, validator, indexes } of definitions) {
    if (mode === 'locks' && name !== 'locks') continue;
    const info = existing.find((entry) => entry.name === name);
    if (!info) {
      if (mode === 'verify') throw new OperatorError(`Missing collection ${name}. Run db:migrate.`);
      try {
        await db.createCollection(name, { validator });
      } catch (error) {
        if (!(error instanceof mongo.MongoServerError && error.code === 48)) throw error;
        // A concurrent first boot may have created locks. Recheck its definition.
        return syncSchema(db, mode);
      }
    } else {
      const opts = info.options;
      if (
        info.type !== 'collection' ||
        opts?.capped ||
        opts?.collation ||
        (opts?.validationLevel ?? 'strict') !== 'strict' ||
        (opts?.validationAction ?? 'error') !== 'error'
      )
        incompatible(name);
      if (!opts?.validator && mode !== 'verify') {
        const invalid = await db
          .collection(name)
          .countDocuments({ $nor: [validator] }, { limit: 1 });
        if (invalid) incompatible(name);
        await db.command({ collMod: name, validator });
      } else if (!isDeepStrictEqual(opts?.validator, validator)) incompatible(name);
    }

    const collection = db.collection(name);
    const actual = await collection.indexes();
    const missing = indexes.filter((expected) => {
      const found = actual.find((index) => index.name === expected.name);
      if (!found) return true;
      if (
        !isDeepStrictEqual(Object.entries(found.key), Object.entries(expected.key)) ||
        Boolean(found.unique) !== Boolean(expected.unique) ||
        found.sparse ||
        found.hidden ||
        found.collation ||
        found.expireAfterSeconds !== expected.expireAfterSeconds ||
        !isDeepStrictEqual(found.partialFilterExpression, expected.partialFilterExpression)
      )
        incompatible(expected.name);
      return false;
    });
    if (!missing.length) continue;
    if (mode === 'verify') throw new OperatorError(`Missing index on ${name}. Run db:migrate.`);
    try {
      await collection.createIndexes(missing);
    } catch (error) {
      if (error instanceof mongo.MongoServerError && (error.code === 85 || error.code === 86))
        incompatible(name);
      throw error;
    }
  }
}
