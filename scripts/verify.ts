import { verifyDatesheets } from '@/lib/db/migrations/004_datesheets';
import { verifyAvatars } from '@/lib/db/migrations/003_student_avatars';
import type { ClientSession, mongo, Types } from 'mongoose';
import { definitions, syncSchema } from '@/lib/db/migrations/001_init_collections_and_indexes';
import { verifyDefaults } from '@/lib/db/migrations/002_init_counters_and_defaults';
import { models } from '@/lib/db/modelRegistry';
import { OperatorError, runCommand } from '@/lib/db/operations';
import { withTransaction } from '@/lib/db/transaction';
import { allocateInstallmentsFifo } from '@/lib/decimal';
import { checkHistory } from './migrate';

async function counts(
  db: mongo.Db,
  session: ClientSession,
  name: 'enrollments' | 'qaParticipation' | 'qaAnswers',
) {
  const roster = name === 'enrollments';
  const rows = await db
    .collection(name)
    .aggregate<{ _id: Types.ObjectId; count: number }>(
      [
        { $match: roster ? { status: 'ENROLLED' } : {} },
        { $group: { _id: roster ? '$offeringId' : '$formId', count: { $sum: 1 } } },
      ],
      { session },
    )
    .toArray();
  return new Map(rows.map(({ _id, count }) => [String(_id), count]));
}

async function verifyRosters(db: mongo.Db, session: ClientSession) {
  const enrolled = await counts(db, session, 'enrollments');
  const offerings = await models.offerings.find({}, 'occupied capacity', { session }).lean();
  for (const { _id, occupied, capacity } of offerings) {
    if (occupied !== (enrolled.get(String(_id)) ?? 0) || occupied > capacity) {
      throw new OperatorError('Roster mismatch. Reconcile occupied seats with active enrollments.');
    }
    enrolled.delete(String(_id));
  }
  if (enrolled.size)
    throw new OperatorError('Active enrollment has no offering. Review the roster.');
}

async function verifyLedger(session: ClientSession) {
  const net = new Map<string, number>();
  const receipts = await models.receipts
    .find({}, 'invoiceId amountMinor reversedAt', { session })
    .lean();
  const mismatch = new OperatorError(
    'Invoice balance mismatch. Reconcile lines, installments and unreversed receipts.',
  );
  for (const { invoiceId, amountMinor, reversedAt } of receipts) {
    const key = String(invoiceId);
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw mismatch;
    const sum = (net.get(key) ?? 0) + (reversedAt ? 0 : amountMinor);
    if (!Number.isSafeInteger(sum)) throw mismatch;
    net.set(key, sum);
  }
  const invoices = await models.invoices
    .find({}, 'lines installments totalMinor state live', { session })
    .lean();
  for (const { _id, lines, installments, totalMinor, state, live } of invoices) {
    const received = net.get(String(_id)) ?? 0;
    if (
      (received > 0 && state !== 'ISSUED') ||
      (state === 'ISSUED' && !live) ||
      (state === 'VOID' && live)
    )
      throw mismatch;
    if (
      installments.some((item, i) => i > 0 && (installments[i - 1]?.dueDate ?? '') >= item.dueDate)
    )
      throw mismatch;
    if (
      lines.some(({ amountMinor }) => amountMinor <= 0 || !Number.isSafeInteger(amountMinor)) ||
      lines.reduce((sum, line) => sum + line.amountMinor, 0) !== totalMinor
    )
      throw mismatch;
    try {
      const ledger = allocateInstallmentsFifo(installments, received);
      const due = ledger.installments.reduce((sum, item) => sum + item.balanceMinor, 0);
      if (ledger.totalMinor !== totalMinor || due !== totalMinor - received) throw mismatch;
    } catch {
      throw mismatch;
    }
    net.delete(String(_id));
  }
  if (net.size) throw mismatch;
}

async function verifyFeedback(db: mongo.Db, session: ClientSession) {
  for (const { name, validator } of definitions) {
    if (name !== 'qaAnswers' && name !== 'qaParticipation') continue;
    if (await db.collection(name).countDocuments({ $nor: [validator] }, { session, limit: 1 })) {
      throw new OperatorError(
        'QA privacy violation. Restrict access and review answer and participation fields.',
      );
    }
  }
  const markers = await counts(db, session, 'qaParticipation');
  const answers = await counts(db, session, 'qaAnswers');
  const forms = await models.qaForms.distinct('_id').session(session);
  for (const form of forms) {
    const key = String(form);
    if (markers.get(key) !== answers.get(key))
      throw new OperatorError('QA counts differ for a form. Review submission integrity.');
    markers.delete(key);
    answers.delete(key);
  }
  if (markers.size || answers.size) throw new OperatorError('QA data references a missing form.');
}

export async function verifyData(db: mongo.Db, session: ClientSession) {
  await verifyDefaults(db, session);
  await verifyRosters(db, session);
  await verifyLedger(session);
  await verifyFeedback(db, session);
}

export async function verify(db: mongo.Db) {
  await checkHistory(db);
  await syncSchema(db, 'verify');
  await verifyAvatars(db);
  await verifyDatesheets(db);
  await withTransaction((session) => verifyData(db, session));
}

await runCommand(import.meta, async (db) => {
  await verify(db);
  const indexes = definitions.reduce((count, entry) => count + entry.indexes.length, 0);
  console.log(
    `Verified ${String(definitions.length + 2)} collections, ${String(indexes + 1)} named indexes, rosters, balances and QA privacy.`,
  );
});
