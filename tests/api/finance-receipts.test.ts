import { randomUUID } from 'node:crypto';
import { beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { POST as draft } from '@/app/api/v1/invoices/drafts/route';
import { PATCH as edit } from '@/app/api/v1/invoices/[id]/draft/route';
import { POST as issue } from '@/app/api/v1/invoices/[id]/issue/route';
import { GET as detail } from '@/app/api/v1/invoices/[id]/route';
import { POST as post } from '@/app/api/v1/invoices/[id]/receipts/route';
import { POST as reverse } from '@/app/api/v1/receipts/[id]/reverse/route';
import { models as db } from '@/lib/db/modelRegistry';
import { utcToCampus } from '@/lib/time';
import { demoApi } from '../helpers/demoApi';
const request = demoApi('finance-receipts');
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const data = z.object({
  data: z.object({
    id: z.string(),
    version: z.number().optional(),
    invoice: z
      .object({
        netPaidMinor: z.number(),
        balanceMinor: z.number(),
        paymentStatus: z.string(),
        installmentAllocations: z.array(
          z.object({ paidMinor: z.number(), balanceMinor: z.number() }),
        ),
      })
      .optional(),
  }),
});
let id: string, other: string;
const day = utcToCampus(new Date()).date;
beforeAll(async () => {
  const student = await db.users.findOne({ email: 'student12@example.test' }).lean().orFail();
  const term = await db.terms.findOne({ code: 'SPRING-2026' }).lean().orFail();
  const created = await draft(
    await request('invoices/drafts', 'admin', {
      body: { studentId: String(student._id), termId: String(term._id) },
    }),
  );
  expect(created.status).toBe(201);
  const row = data.parse(await created.json()).data;
  id = row.id;
  const installments = [
    { key: 'one', dueDate: '2026-04-01', amountMinor: 2_000_000 },
    { key: 'two', dueDate: '2026-05-01', amountMinor: 3_000_000 },
  ];
  const updated = await edit(
    await request(`invoices/${id}/draft`, 'admin', {
      method: 'PATCH',
      body: { installments },
      version: row.version ?? 1,
    }),
    ctx(id),
  );
  expect(updated.status).toBe(200);
  const req = await request(`invoices/${id}/issue`, 'admin', { body: {} });
  req.headers.set('Idempotency-Key', randomUUID());
  expect((await issue(req, ctx(id))).status).toBe(200);
  const peer = await db.users.findOne({ email: 'student02@example.test' }).lean().orFail();
  other = String((await db.invoices.findOne({ studentId: peer._id }).lean().orFail())._id);
});
async function payment(
  user: string,
  invoiceId: string,
  body: object,
  key: string | null = randomUUID(),
) {
  const req = await request(`invoices/${invoiceId}/receipts`, user, { body });
  if (key) req.headers.set('Idempotency-Key', key);
  return post(req, ctx(invoiceId));
}
async function reversal(
  user: string,
  receiptId: string,
  body: object,
  key: string | null = randomUUID(),
) {
  const req = await request(`receipts/${receiptId}/reverse`, user, { body });
  if (key) req.headers.set('Idempotency-Key', key);
  return reverse(req, ctx(receiptId));
}
it('T07 posts FIFO, prevents duplicates and overpayment, then reverses without deleting history', async () => {
  const firstBody = { reference: 'cash-ref-1', amountMinor: 2_500_000, paidOn: day };
  const key = randomUUID();
  expect((await payment('staff.finance', id, firstBody, null)).status).toBe(428);
  const first = await payment('staff.finance', id, firstBody, key);
  expect(first.status).toBe(201);
  const firstData: unknown = await first.json();
  expect(data.parse(firstData).data.invoice).toMatchObject({
    netPaidMinor: 2_500_000,
    balanceMinor: 2_500_000,
    paymentStatus: 'PARTIAL',
    installmentAllocations: [
      { paidMinor: 2_000_000, balanceMinor: 0 },
      { paidMinor: 500_000, balanceMinor: 2_500_000 },
    ],
  });
  const replay = await payment('staff.finance', id, firstBody, key);
  expect(replay.status).toBe(201);
  expect(await replay.json()).toEqual(firstData);
  expect((await payment('staff.finance', id, { ...firstBody, amountMinor: 1 }, key)).status).toBe(
    409,
  );
  const duplicate = await payment('staff.finance', id, {
    ...firstBody,
    reference: 'CASH-REF-1',
    amountMinor: 1,
  });
  expect(duplicate.status).toBe(409);
  expect(await duplicate.json()).toMatchObject({ error: { code: 'DUPLICATE' } });
  const excess = await payment('staff.finance', id, {
    ...firstBody,
    reference: 'cash-ref-2',
    amountMinor: 3_000_000,
  });
  expect(excess.status).toBe(409);
  expect(await excess.json()).toMatchObject({ error: { code: 'OVERPAYMENT' } });
  const second = await payment('staff.finance', id, { ...firstBody, reference: 'cash-ref-2' });
  expect(second.status).toBe(201);
  const secondData = data.parse(await second.json()).data;
  expect(secondData.invoice).toMatchObject({ balanceMinor: 0, paymentStatus: 'PAID' });
  expect((await reversal('admin', secondData.id, { reason: '' })).status).toBe(422);
  expect((await reversal('admin', secondData.id, { reason: 'Correction' }, null)).status).toBe(428);
  const reverseKey = randomUUID();
  const reversed = await reversal('admin', secondData.id, { reason: 'Correction' }, reverseKey);
  expect(reversed.status).toBe(200);
  const reverseBody: unknown = await reversed.json();
  expect(data.parse(reverseBody).data.invoice).toMatchObject({
    balanceMinor: 2_500_000,
    paymentStatus: 'PARTIAL',
  });
  const again = await reversal('admin', secondData.id, { reason: 'Correction' }, reverseKey);
  expect(await again.json()).toEqual(reverseBody);
  expect((await reversal('admin', secondData.id, { reason: 'Again' })).status).toBe(409);
  const view = await detail(await request(`invoices/${id}`, 'student12'), ctx(id));
  expect(view.status).toBe(200);
  const history = z
    .object({
      data: z.object({
        receipts: z.array(
          z.object({
            id: z.string(),
            reversalReason: z.string().nullable(),
            reversedAt: z.string().nullable(),
          }),
        ),
      }),
    })
    .parse(await view.json()).data.receipts;
  const reversedRecord = history.find((receipt) => receipt.id === secondData.id);
  expect(reversedRecord?.reversalReason).toBe('Correction');
  expect(reversedRecord?.reversedAt).toBeTruthy();
  expect(
    await db.outbox.countDocuments({ kind: { $in: ['RECEIPT_POSTED', 'RECEIPT_REVERSED'] } }),
  ).toBe(3);
});
it('T13 restricts posting by role and department and reserves reversal for Admin', async () => {
  const body = { reference: 'auth-test', amountMinor: 1, paidOn: day };
  expect((await payment('staff.finance', other, body)).status).toBe(403);
  expect((await payment('teacher.ali', id, body)).status).toBe(403);
  expect((await payment('student12', id, body)).status).toBe(403);
  const receipt = await db.receipts.findOne({ invoiceId: id }).lean().orFail();
  expect((await reversal('staff.finance', String(receipt._id), { reason: 'No' })).status).toBe(403);
  const staff = await db.users.findOne({ email: 'staff.finance@example.test' }).lean().orFail();
  await db.staffGrants.updateOne({ staffId: staff._id }, { $set: { grants: ['finance.draft'] } });
  expect((await payment('staff.finance', id, body)).status).toBe(403);
});
