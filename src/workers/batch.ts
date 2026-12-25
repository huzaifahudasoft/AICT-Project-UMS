import 'server-only';
import { randomUUID } from 'node:crypto';
import { models as db } from '@/lib/db/modelRegistry';
import { log } from '@/lib/http/logger';

const kinds: Record<string, { title: string; resourceType: string }> = {
  SCHEDULE_RELEASE: { title: 'Schedule updated', resourceType: 'slot' },
  ENROLLMENT_CONFIRMED: { title: 'Enrollment confirmed', resourceType: 'enrollment' },
  ATTENDANCE_RISK: { title: 'Attendance warning', resourceType: 'enrollment' },
  RESULTS_PUBLISHED: { title: 'Results published', resourceType: 'result' },
  INVOICE_ISSUED: { title: 'Invoice issued', resourceType: 'invoice' },
  RECEIPT_POSTED: { title: 'Payment recorded', resourceType: 'receipt' },
  RECEIPT_REVERSED: { title: 'Payment reversed', resourceType: 'receipt' },
  CASE_UPDATED: { title: 'Service case updated', resourceType: 'case' },
  CASE_DECIDED: { title: 'Service case decided', resourceType: 'case' },
  WITHDRAWAL_APPROVED: { title: 'Withdrawal approved', resourceType: 'case' },
  ANNOUNCEMENT_PUBLISHED: { title: 'New announcement', resourceType: 'announcement' },
};
const backoff = [1, 5, 30, 120, 600];
export async function runOutboxBatch({
  limit = 100,
  now,
  workerId = randomUUID(),
}: { limit?: number; now?: Date; workerId?: string } = {}) {
  let completed = 0;
  let failed = 0;
  for (let i = 0; i < Math.max(0, Math.min(limit, 1000)); i++) {
    const time = now ?? new Date();
    const leaseOwner = `${workerId}:${randomUUID()}`;
    const event = await db.outbox
      .findOneAndUpdate(
        {
          $or: [
            // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
            { state: 'PENDING', nextRunAt: { $lte: new Date(time.getTime()) } },
            // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
            { state: 'PROCESSING', leaseUntil: { $lte: new Date(time.getTime()) } },
          ],
        },
        {
          $set: { state: 'PROCESSING', leaseUntil: new Date(time.getTime() + 30_000), leaseOwner },
          $inc: { attempts: 1 },
        },
        { returnDocument: 'after', sort: { nextRunAt: 1, _id: 1 } },
      )
      .lean();
    if (!event) break;
    try {
      const kind = kinds[event.kind];
      if (!kind) throw new Error('UNSUPPORTED_KIND');
      for (const userId of event.recipientIds) {
        await db.notifications.updateOne(
          { userId, eventKey: event.eventKey },
          {
            $setOnInsert: {
              userId,
              eventKey: event.eventKey,
              kind: event.kind,
              title: kind.title,
              resourceType: kind.resourceType,
              resourceId: event.resourceId,
            },
          },
          { upsert: true },
        );
      }
      const result = await db.outbox.updateOne(
        { _id: event._id, state: 'PROCESSING', leaseOwner },
        {
          $set: { state: 'COMPLETED' },
          $unset: { leaseUntil: 1, leaseOwner: 1, lastErrorCode: 1 },
        },
      );
      if (result.modifiedCount) completed++;
    } catch {
      const seconds = backoff[event.attempts - 1];
      await db.outbox.updateOne(
        { _id: event._id, state: 'PROCESSING', leaseOwner },
        {
          $set: {
            state: seconds === undefined ? 'DEAD' : 'PENDING',
            nextRunAt: new Date(time.getTime() + (seconds ?? 0) * 1000),
            lastErrorCode: kinds[event.kind] ? 'DELIVERY_FAILED' : 'UNSUPPORTED_KIND',
          },
          $unset: { leaseUntil: 1, leaseOwner: 1 },
        },
      );
      failed++;
      log('error', 'outbox.delivery', {
        outcome: 'failed',
        code: kinds[event.kind] ? 'DELIVERY_FAILED' : 'UNSUPPORTED_KIND',
      });
    }
  }
  return { completed, failed };
}
