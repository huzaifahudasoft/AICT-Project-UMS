import { randomUUID } from 'node:crypto';
import { beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { GET as templates, POST as createTemplate } from '@/app/api/v1/finance/templates/route';
import { PATCH as edit } from '@/app/api/v1/invoices/[id]/draft/route';
import { POST as issue } from '@/app/api/v1/invoices/[id]/issue/route';
import { GET as detail } from '@/app/api/v1/invoices/[id]/route';
import { POST as voidInvoice } from '@/app/api/v1/invoices/[id]/void/route';
import { POST as draft } from '@/app/api/v1/invoices/drafts/route';
import { GET as list } from '@/app/api/v1/invoices/route';
import { models as db } from '@/lib/db/modelRegistry';
import { demoApi } from '../helpers/demoApi';
const request = demoApi('finance-invoices');
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const response = z.object({
  data: z.object({
    id: z.string(),
    version: z.number(),
    voucherNo: z.string().nullable().optional(),
    state: z.string().optional(),
    revision: z.number().optional(),
  }),
});
let student: string, peer: string, term: string, program: string, partial: string;
let id: string;
const lines = [{ label: 'Tuition', amountMinor: 5_000_000 }];
const split = [
  { key: 'a', dueDate: '2026-04-01', amountMinor: 2_000_000 },
  { key: 'b', dueDate: '2026-05-01', amountMinor: 3_000_000 },
];
beforeAll(async () => {
  const eeStudent = await db.users.findOne({ email: 'student12@example.test' }).lean().orFail();
  student = String(eeStudent._id);
  program = String(eeStudent.programId);
  peer = String((await db.users.findOne({ email: 'student03@example.test' }).lean().orFail())._id);
  term = String((await db.terms.findOne({ code: 'SPRING-2026' }).lean().orFail())._id);
  const partialStudent = await db.users
    .findOne({ email: 'student02@example.test' })
    .lean()
    .orFail();
  partial = String(
    (await db.invoices.findOne({ studentId: partialStudent._id, termId: term }).lean().orFail())
      ._id,
  );
});
it('F07/B07 revisions, department scope, draft validation, issue replay and void history', async () => {
  const body = { programId: program, termId: term, lines };
  const t1 = await createTemplate(await request('finance/templates', 'admin', { body }));
  expect(t1.status).toBe(201);
  const rev = response.parse(await t1.json()).data.revision;
  const t2 = await createTemplate(await request('finance/templates', 'admin', { body }));
  expect(t2.status).toBe(201);
  expect(response.parse(await t2.json()).data.revision).toBe((rev ?? 0) + 1);
  expect(
    (await templates(await request(`finance/templates?programId=${program}`, 'staff.finance')))
      .status,
  ).toBe(200);
  expect(
    (
      await draft(
        await request('invoices/drafts', 'staff.finance', {
          body: { studentId: peer, termId: term },
        }),
      )
    ).status,
  ).toBe(403);
  const created = await draft(
    await request('invoices/drafts', 'staff.finance', {
      body: { studentId: student, termId: term },
    }),
  );
  expect(created.status).toBe(201);
  const row = response.parse(await created.json()).data;
  id = row.id;
  const duplicate = await draft(
    await request('invoices/drafts', 'admin', { body: { studentId: student, termId: term } }),
  );
  expect(duplicate.status).toBe(409);
  expect(await duplicate.json()).toMatchObject({ error: { code: 'DUPLICATE' } });
  const patch = async (installments: object[], version?: number) =>
    edit(
      await request(`invoices/${id}/draft`, 'admin', {
        method: 'PATCH',
        body: { installments },
        ...(version !== undefined && { version }),
      }),
      ctx(id),
    );
  expect((await patch(split)).status).toBe(428);
  expect((await patch(split, row.version + 1)).status).toBe(412);
  expect((await patch([...split].reverse(), row.version)).status).toBe(422);
  expect(
    (await patch([{ ...split[0], amountMinor: 1 }, split[1] as object], row.version)).status,
  ).toBe(422);
  const saved = await patch(split, row.version);
  expect(saved.status).toBe(200);
  const version = response.parse(await saved.json()).data.version;
  const key = randomUUID();
  async function release(body: object, keyValue: string | null) {
    const r = await request(`invoices/${id}/issue`, 'admin', { body });
    if (keyValue) r.headers.set('Idempotency-Key', keyValue);
    return issue(r, ctx(id));
  }
  expect((await release({ version }, null)).status).toBe(428);
  const first = await release({ version }, key);
  expect(first.status).toBe(200);
  const firstBody: unknown = await first.json();
  const published = response.parse(firstBody).data;
  expect(published.voucherNo).toMatch(/^VCH-SPRING-2026-\d{5}$/);
  const replay = await release({ version }, key);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(firstBody);
  expect((await release({ version: version + 1 }, key)).status).toBe(409);
  expect((await patch(split, version)).status).toBe(409);
  const stored = await db.invoices.findById(id).lean().orFail();
  expect(stored.snapshot).toMatchObject({
    institution: 'Campus Atlas',
    lines,
    installments: split,
  });
  expect(await db.outbox.countDocuments({ kind: 'INVOICE_ISSUED', resourceId: stored._id })).toBe(
    1,
  );
  expect(
    (await db.counters.findOne({ namespace: 'voucher:SPRING-2026' }).lean().orFail()).value,
  ).toBe(1);
  expect(
    (
      await voidInvoice(
        await request(`invoices/${partial}/void`, 'admin', { body: { reason: 'Correction' } }),
        ctx(partial),
      )
    ).status,
  ).toBe(409);
  const voided = await voidInvoice(
    await request(`invoices/${id}/void`, 'admin', { body: { reason: 'Correction' } }),
    ctx(id),
  );
  expect(voided.status).toBe(200);
  expect(await voided.json()).toMatchObject({
    data: { state: 'VOID', live: false, voucherNo: published.voucherNo },
  });
  expect(
    (
      await draft(
        await request('invoices/drafts', 'admin', { body: { studentId: student, termId: term } }),
      )
    ).status,
  ).toBe(201);
});
it('T13 denies Teacher, peer, and unauthorized Staff while exposing own issued ledger', async () => {
  expect((await templates(await request('finance/templates', 'teacher.ali'))).status).toBe(403);
  expect((await list(await request('invoices', 'teacher.ali'))).status).toBe(403);
  expect((await templates(await request('finance/templates', 'staff.registrar'))).status).toBe(403);
  expect(
    (
      await issue(
        await request(`invoices/${partial}/issue`, 'staff.finance', { body: {} }),
        ctx(partial),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await voidInvoice(
        await request(`invoices/${partial}/void`, 'staff.finance', { body: { reason: 'x' } }),
        ctx(partial),
      )
    ).status,
  ).toBe(403);
  expect([403, 404]).toContain(
    (await detail(await request(`invoices/${partial}`, 'student01'), ctx(partial))).status,
  );
  const own = await list(await request('invoices', 'student02'));
  expect(own.status).toBe(200);
  expect(await own.json()).toMatchObject({
    data: [
      expect.objectContaining({
        id: partial,
        netPaidMinor: 2_500_000,
        balanceMinor: 2_500_000,
        paymentStatus: 'PARTIAL',
      }),
    ],
  });
});

it('isolates post-only Staff, preserves distinct voucher numbers, and allows a fully reversed void', async () => {
  const staff = await db.users.findOne({ email: 'staff.finance@example.test' }).lean().orFail();
  await db.staffGrants.updateOne({ staffId: staff._id }, { $set: { grants: ['finance.post'] } });
  expect((await templates(await request('finance/templates', 'staff.finance'))).status).toBe(403);
  expect(
    (
      await draft(
        await request('invoices/drafts', 'staff.finance', {
          body: { studentId: student, termId: term },
        }),
      )
    ).status,
  ).toBe(403);
  const replacement = await db.invoices
    .findOne({ studentId: student, termId: term, state: 'DRAFT' })
    .lean()
    .orFail();
  expect(
    (
      await detail(
        await request(`invoices/${String(replacement._id)}`, 'staff.finance'),
        ctx(String(replacement._id)),
      )
    ).status,
  ).toBe(404);
  expect(
    (await detail(await request(`invoices/${partial}`, 'staff.finance'), ctx(partial))).status,
  ).toBe(403);
  const req = await request(`invoices/${String(replacement._id)}/issue`, 'admin', { body: {} });
  req.headers.set('Idempotency-Key', randomUUID());
  const issued = await issue(req, ctx(String(replacement._id)));
  expect(issued.status).toBe(200);
  expect(response.parse(await issued.json()).data.voucherNo).toBe('VCH-SPRING-2026-00002');
  expect(
    (
      await detail(
        await request(`invoices/${String(replacement._id)}`, 'staff.finance'),
        ctx(String(replacement._id)),
      )
    ).status,
  ).toBe(200);
  await db.receipts.updateMany(
    { invoiceId: partial },
    { $set: { reversedAt: new Date(), reversedBy: staff._id, reason: 'Test reversal' } },
  );
  const voided = await voidInvoice(
    await request(`invoices/${partial}/void`, 'admin', {
      body: { reason: 'All payments reversed' },
    }),
    ctx(partial),
  );
  expect(voided.status).toBe(200);
  expect(await voided.json()).toMatchObject({ data: { state: 'VOID', netPaidMinor: 0 } });
});
