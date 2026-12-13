import type { ClientSession, mongo } from 'mongoose';
import { insertOnly, OperatorError } from '../operations';

const namespaces = ['voucher', 'case'];
export const policyKey = { code: 'DEFAULT-2026', revision: 1 };
const bands = (
  [
    ['85', 'A', '4.00'],
    ['80', 'A−', '3.70'],
    ['75', 'B+', '3.30'],
    ['71', 'B', '3.00'],
    ['68', 'B−', '2.70'],
    ['64', 'C+', '2.30'],
    ['60', 'C', '2.00'],
    ['50', 'D', '1.00'],
    ['0', 'F', '0.00'],
  ] as const
).map(([min, letter, points]) => ({ min, letter, points }));

export async function initDefaults(db: mongo.Db, session: ClientSession) {
  for (const namespace of namespaces) {
    await insertOnly(db, session, 'counters', { namespace }, { namespace, value: 0 });
  }
  await insertOnly(db, session, 'policies', policyKey, {
    ...policyKey,
    threshold: '75',
    creditCap: 18,
    bands,
    qaMinimum: 5,
  });
}

export async function verifyDefaults(db: mongo.Db, session: ClientSession) {
  const counters = await db
    .collection('counters')
    .countDocuments({ namespace: { $in: namespaces }, value: { $gte: 0 } }, { session });
  const policy = await db.collection('policies').findOne(policyKey, { session });
  if (counters !== namespaces.length || !policy) {
    throw new OperatorError(
      'Incomplete counters or default policy. Restore the verified records before retrying.',
    );
  }
}
