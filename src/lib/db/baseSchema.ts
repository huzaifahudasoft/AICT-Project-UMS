import { Decimal } from 'decimal.js';
import mongoose, {
  Schema,
  type Document,
  type IndexOptions,
  type SchemaDefinition,
  type Types,
} from 'mongoose';
import { z } from 'zod';
import { parseCampusDate } from '@/lib/time';
import type { CollectionName } from './index';

export const text = { type: String, required: true, trim: true } as const;
export const code = { ...text, uppercase: true } as const;
export const instant = { type: Date, required: true } as const;
export const timeWindow = {
  opensAt: instant,
  closesAt: {
    ...instant,
    validate(this: { opensAt: Date }, end: Date) {
      return end > this.opensAt;
    },
  },
} as const;
export const flag = { type: Boolean, required: true } as const;
export const objectId = { type: Schema.Types.ObjectId, required: true } as const;
export const localDate = {
  type: String,
  required: true,
  validate: (value: string) => parseCampusDate(value).toString() === value,
} as const;

const payload = z.record(z.string(), z.json());
export const jsonObject = {
  type: Schema.Types.Mixed,
  required: true,
  validate: (value: unknown) => payload.safeParse(value).success,
} as const;

export function isTimeZone(timeZone: string) {
  try {
    return Boolean(new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone);
  } catch {
    return false;
  }
}

export function ref(collection: CollectionName) {
  return { ...objectId, ref: collection } as const;
}

export function optionalRef(collection: CollectionName) {
  return { type: Schema.Types.ObjectId, ref: collection } as const;
}

export function oneOf<const T extends readonly string[]>(values: T) {
  return { ...text, enum: values } as const;
}

export function integer(min = 1, max = Number.MAX_SAFE_INTEGER) {
  return { type: Number, required: true, min, max, validate: Number.isSafeInteger } as const;
}

export function decimal({ positive = false, max }: { positive?: boolean; max?: number } = {}) {
  return {
    type: Schema.Types.Decimal128,
    required: true,
    validate(value: Types.Decimal128) {
      const n = new Decimal(value.toString());
      return n.isFinite() && (positive ? n.gt(0) : n.gte(0)) && (max === undefined || n.lte(max));
    },
  } as const;
}

export const schemaOptions = {
  strict: 'throw',
  versionKey: false,
  id: false,
  minimize: false,
  autoIndex: false,
  autoCreate: false,
  bufferCommands: false,
} as const;

export function baseSchema<const T extends SchemaDefinition>(
  collection: Exclude<CollectionName, 'qaAnswers'>,
  fields: T,
) {
  return Schema.create(
    { ...fields, version: { ...integer(), default: 1 } },
    { ...schemaOptions, collection, timestamps: true },
  );
}

export function embedded<const T extends SchemaDefinition>(fields: T) {
  return Schema.create(fields, { ...schemaOptions, _id: false });
}

export function items<const T extends SchemaDefinition>(fields: T) {
  return {
    type: [embedded(fields)],
    default: undefined,
    castNonArrays: false,
    required: true,
    validate: (rows: unknown[]) => rows.length > 0 && rows.every((row) => row != null),
  } as const;
}

function collectionOf(schema: Schema) {
  const collection = schema.get('collection');
  if (!collection) throw new Error('An explicit collection name is required.');
  return collection;
}

export function namedIndex(
  schema: Schema,
  keys: Record<string, 1 | -1>,
  options: IndexOptions = {},
) {
  const name = `${options.unique ? 'uq' : 'idx'}_${collectionOf(schema)}_${Object.keys(keys).join('_')}`;
  schema.index(keys, { ...options, name });
}

export function getOrCreateModel<S extends Schema>(schema: S) {
  const name = collectionOf(schema);
  return mongoose.models[name] ? mongoose.model<S>(name) : mongoose.model<S>(name, schema, name);
}

export function protectHistory(schema: Schema, mode: 'no-delete' | 'append-only') {
  const appendOnly = mode === 'append-only';
  function deny(): never {
    throw new Error(
      `${collectionOf(schema)}: ${appendOnly ? 'append-only' : 'deletion forbidden'}`,
    );
  }
  schema.pre('deleteOne', { document: true, query: true }, deny);
  schema.pre(['deleteMany', 'findOneAndDelete'], deny);
  schema.pre('bulkWrite', function (ops) {
    for (const op of ops) {
      if ('deleteOne' in op || 'deleteMany' in op || (appendOnly && !('insertOne' in op))) deny();
    }
  });
  if (!appendOnly) return;
  schema.pre('save', function (this: Document) {
    if (!this.isNew) deny();
  });
  schema.pre('updateOne', { document: true, query: true }, deny);
  schema.pre(['updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace'], deny);
}
