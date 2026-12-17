import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { GET as readiness } from '@/app/api/v1/terms/[id]/readiness/route';
import { POST as rollover } from '@/app/api/v1/terms/[id]/rollover/route';
import { models as db } from '@/lib/db/modelRegistry';
import { demoApi } from '../helpers/demoApi';

const request = demoApi('settings-terms-test');
const context = (id: string) => ({ params: Promise.resolve({ id }) });

it('reports only aggregate readiness and rolls over structural offerings once', async () => {
  const source = await db.terms.findOne({ status: 'ACTIVE' }).lean().orFail();
  const sourceId = String(source._id);
  const target = await db.terms.create({
    code: 'TEST-ROLLOVER',
    startDate: '2030-01-01',
    endDate: '2030-06-01',
    timezone: 'Asia/Karachi',
    policyId: source.policyId,
    status: 'DRAFT',
  });
  const path = `terms/${sourceId}`;
  const result = await readiness(await request(`${path}/readiness`, 'admin'), context(sourceId));
  expect(result.status).toBe(200);
  const raw: unknown = await result.json();
  const body = z
    .object({
      data: z.object({
        activeEnrollments: z.number(),
        draftSlots: z.number(),
        draftInvoices: z.number(),
      }),
    })
    .parse(raw);
  expect(body.data.activeEnrollments).toBe(
    await db.enrollments.countDocuments({ termId: source._id, status: 'ENROLLED' }),
  );
  expect(body.data.draftSlots).toBe(
    await db.slots.countDocuments({ termId: source._id, status: 'DRAFT' }),
  );
  expect(body.data.draftInvoices).toBe(
    await db.invoices.countDocuments({ termId: source._id, state: 'DRAFT' }),
  );
  expect(JSON.stringify(raw)).not.toMatch(/score|grade|notes/i);
  for (const role of ['staff.registrar', 'teacher.ali', 'student01']) {
    expect(
      (await readiness(await request(`${path}/readiness`, role), context(sourceId))).status,
    ).toBe(403);
  }
  const key = randomUUID();
  const invoke = async (role: string, idempotency = key) => {
    const req = await request(`${path}/rollover`, role, {
      body: { targetTermId: String(target._id) },
    });
    req.headers.set('Idempotency-Key', idempotency);
    return rollover(req, context(sourceId));
  };
  for (const role of ['staff.registrar', 'teacher.ali', 'student01'])
    expect((await invoke(role)).status).toBe(403);
  const first = await invoke('admin');
  expect(first.status).toBe(200);
  const payload = z.object({ data: z.unknown() }).parse(await first.json());
  const replay = await invoke('admin');
  expect(replay.status).toBe(200);
  expect(z.object({ data: z.unknown() }).parse(await replay.json()).data).toEqual(payload.data);
  const copied = await db.offerings.find({ termId: target._id }).lean();
  expect(copied.length).toBe(
    await db.offerings.countDocuments({ termId: source._id, status: { $ne: 'ARCHIVED' } }),
  );
  expect(copied.every((row) => row.status === 'DRAFT' && row.occupied === 0)).toBe(true);
  expect(await db.enrollments.countDocuments({ termId: target._id })).toBe(0);
  expect(await db.results.countDocuments({ termId: target._id })).toBe(0);
  expect(await db.marks.countDocuments({ offeringId: { $in: copied.map((row) => row._id) } })).toBe(
    0,
  );
  expect(await db.invoices.countDocuments({ termId: target._id })).toBe(0);
  expect(
    await db.receipts.countDocuments({
      invoiceId: { $in: await db.invoices.distinct('_id', { termId: target._id }) },
    }),
  ).toBe(0);
  expect(await db.audit.countDocuments({ action: 'terms.rollover', entityId: target._id })).toBe(1);
});

it('validates branding and immutable policy revisions and preserves issued invoice branding', async () => {
  const settings = await import('@/app/api/v1/settings/route');
  const policies = await import('@/app/api/v1/policies/route');
  const patchPolicy = await import('@/app/api/v1/policies/[id]/route');
  const template = await import('@/app/api/v1/finance/templates/route');
  const draft = await import('@/app/api/v1/invoices/drafts/route');
  const issue = await import('@/app/api/v1/invoices/[id]/issue/route');
  const current = z
    .object({ data: z.object({ version: z.number() }) })
    .parse(await (await settings.GET(await request('settings', 'admin'))).json()).data;
  const patch = async (body: object, version?: number, role = 'admin') =>
    settings.PATCH(
      await request('settings', role, {
        method: 'PATCH',
        body,
        ...(version !== undefined && { version }),
      }),
    );
  for (const body of [
    { accentColor: 'red' },
    { accentColor: '#123456; url(javascript:x)' },
    { branding: 'javascript:alert(1)' },
    { timezone: 'Mars/Crater' },
    { extra: true },
  ])
    expect((await patch(body)).status).toBe(422);
  for (const role of ['staff.registrar', 'teacher.ali', 'student01'])
    expect((await patch({ branding: 'Forbidden' }, undefined, role)).status).toBe(403);
  const oldInvoice = await db.invoices.findOne({ state: 'ISSUED' }).lean().orFail();
  const oldSnapshot: unknown = oldInvoice.snapshot;
  const edited = await patch({ branding: 'New Campus', accentColor: '#2468AC' }, current.version);
  expect(edited.status).toBe(200);
  expect((await patch({ branding: 'Stale' }, current.version)).status).toBe(412);
  expect((await db.invoices.findById(oldInvoice._id).lean().orFail()).snapshot).toEqual(
    oldSnapshot,
  );
  expect(
    await db.audit
      .findOne({ action: 'settings.update', 'sanitizedDiff.after': 'New Campus' })
      .lean(),
  ).toMatchObject({ sanitizedDiff: { before: 'Campus Atlas', after: 'New Campus' } });
  const student = await db.users.findOne({ email: 'student12@example.test' }).lean().orFail();
  const term = await db.terms.findOne({ status: 'ACTIVE' }).lean().orFail();
  const tpl = await template.POST(
    await request('finance/templates', 'admin', {
      body: {
        programId: String(student.programId),
        termId: String(term._id),
        lines: [{ label: 'Tuition', amountMinor: 5000 }],
      },
    }),
  );
  expect(tpl.status).toBe(201);
  const created = await draft.POST(
    await request('invoices/drafts', 'admin', {
      body: { studentId: String(student._id), termId: String(term._id) },
    }),
  );
  expect(created.status).toBe(201);
  const invoice = z
    .object({ data: z.object({ id: z.string(), version: z.number() }) })
    .parse(await created.json()).data;
  const issueRequest = await request(`invoices/${invoice.id}/issue`, 'admin', {
    body: { version: invoice.version },
  });
  issueRequest.headers.set('Idempotency-Key', randomUUID());
  expect((await issue.POST(issueRequest, context(invoice.id))).status).toBe(200);
  expect((await db.invoices.findById(invoice.id).lean().orFail()).snapshot).toMatchObject({
    institution: 'New Campus',
  });
  const policy = await db.policies.findById(term.policyId).lean().orFail();
  const scale = {
    code: 'TEST-GRADES',
    threshold: 75,
    creditCap: 18,
    qaMinimum: 5,
    bands: [
      { min: 80, letter: 'A', points: 4 },
      { min: 0, letter: 'F', points: 0 },
    ],
  };
  for (const bands of [
    [scale.bands[0], { min: 80, letter: 'B', points: 3 }, scale.bands[1]],
    [scale.bands[0], { min: 1, letter: 'F', points: 0 }],
  ])
    expect(
      (await policies.POST(await request('policies', 'admin', { body: { ...scale, bands } })))
        .status,
    ).toBe(422);
  expect(
    (await policies.POST(await request('policies', 'admin', { body: { ...scale, threshold: 0 } })))
      .status,
  ).toBe(422);
  const mutate = async (role: string) =>
    patchPolicy.PATCH(
      await request(`policies/${String(policy._id)}`, role, {
        method: 'PATCH',
        body: { creditCap: 20 },
      }),
      context(String(policy._id)),
    );
  expect((await mutate('admin')).status).toBe(409);
  for (const role of ['staff.registrar', 'teacher.ali', 'student01'])
    expect((await mutate(role)).status).toBe(403);
});

it('closes atomically only after safe readiness blockers clear and locks dependent writes', async () => {
  const close = await import('@/app/api/v1/terms/[id]/close/route');
  const template = await import('@/app/api/v1/finance/templates/route');
  const draft = await import('@/app/api/v1/invoices/drafts/route');
  const attendance = await import('@/app/api/v1/attendance/meetings/route');
  const calendar = await import('@/app/api/v1/calendar/slots/route');
  const marks = await import('@/app/api/v1/offerings/[id]/marks/route');
  const publish = await import('@/app/api/v1/offerings/[id]/results/publish/route');
  const enrollment = await import('@/app/api/v1/enrollments/route');
  const planRoute = await import('@/app/api/v1/offerings/[id]/assessment-plan/route');
  const sheet = await import('@/app/api/v1/attendance/meetings/[id]/entries/route');
  const reopen = await import('@/app/api/v1/results/[id]/reopen/route');
  const editDraft = await import('@/app/api/v1/invoices/[id]/draft/route');
  const patchPolicy = await import('@/app/api/v1/policies/[id]/route');
  const active = await db.terms.findOne({ status: 'ACTIVE' }).lean().orFail();
  const target = await db.terms.findOne({ code: 'TEST-ROLLOVER' }).orFail();
  const section = await db.offerings
    .findOne({
      termId: target._id,
      teacherId: (await db.users.findOne({ email: 'teacher.ali@example.test' }).orFail())._id,
    })
    .lean()
    .orFail();
  const exampleSlot = await db.slots
    .findOne({ kind: 'CLASS', status: 'PUBLISHED' })
    .lean()
    .orFail();
  const admin = await db.users.findOne({ role: 'ADMIN' }).lean().orFail();
  const student = await db.users.findOne({ email: 'student12@example.test' }).lean().orFail();
  if (!student.departmentId) throw new Error('Student department missing');
  const templateRow = await db.feeTemplates.findOne().lean().orFail();
  const slot = await db.slots.create({
    offeringId: section._id,
    termId: target._id,
    roomId: exampleSlot.roomId,
    kind: 'CLASS',
    weekday: 1,
    startMin: 600,
    endMin: 660,
    effectiveFrom: '2030-01-01',
    effectiveTo: '2030-06-01',
    authorId: admin._id,
    status: 'DRAFT',
  });
  const invoice = await db.invoices.create({
    studentId: student._id,
    termId: target._id,
    departmentId: student.departmentId,
    templateId: templateRow._id,
    creatorId: admin._id,
    lines: [{ label: 'Tuition', amountMinor: 5000 }],
    totalMinor: 5000,
    installments: [{ key: 'one', dueDate: '2030-02-01', amountMinor: 5000 }],
    state: 'DRAFT',
    live: true,
  });
  const registration = await db.enrollments.create({
    studentId: student._id,
    termId: target._id,
    offeringId: section._id,
    courseId: section.courseId,
    enrolledAt: mongoose.now(),
    status: 'ENROLLED',
  });
  const withdrawal = await db.cases.create({
    caseNo: 'TEST-CLOSE-22',
    type: 'WITHDRAWAL',
    status: 'PENDING',
    studentId: student._id,
    departmentId: student.departmentId,
    enrollmentId: registration._id,
    subject: 'Request',
    details: 'Private details',
  });
  const plan = await db.plans.create({
    offeringId: section._id,
    status: 'DRAFT',
    publicationNo: 0,
    items: [{ key: 'quiz', name: 'Quiz', group: 'QUIZ', weight: '100', maximum: '100' }],
  });
  await db.terms.updateOne({ _id: active._id }, { $set: { status: 'DRAFT' } });
  await db.terms.updateOne({ _id: target._id }, { $set: { status: 'ACTIVE' } });
  const id = String(target._id);
  const key = randomUUID();
  const invoke = async (
    role = 'admin',
    version: number | null = target.version,
    idem: string | null = key,
  ) => {
    const req = await request(`terms/${id}/close`, role, {
      method: 'POST',
      body: {},
      ...(version !== null && { version }),
    });
    if (idem) req.headers.set('Idempotency-Key', idem);
    return close.POST(req, context(id));
  };
  try {
    expect((await invoke('admin', target.version, null)).status).toBe(428);
    expect((await invoke('admin', null)).status).toBe(428);
    expect((await invoke('admin', target.version + 1)).status).toBe(412);
    for (const role of ['staff.registrar', 'teacher.ali', 'student01'])
      expect((await invoke(role)).status).toBe(403);
    const blocked = await invoke();
    expect(blocked.status).toBe(409);
    const problem: unknown = await blocked.json();
    expect(problem).toMatchObject({
      error: {
        code: 'CONFLICT',
        dependentCounts: {
          draftSlots: 1,
          draftInvoices: 1,
          unpublishedPlans: 1,
          openWithdrawalCases: 1,
          activeEnrollments: 1,
        },
      },
    });
    expect(JSON.stringify(problem)).not.toMatch(/score|grade|notes/i);
    expect((await db.terms.findById(id).lean().orFail()).status).toBe('ACTIVE');
    await db.cases.deleteOne({ _id: withdrawal._id });
    await db.enrollments.deleteOne({ _id: registration._id });
    await db.plans.deleteOne({ _id: plan._id });
    await db.slots.updateOne({ _id: slot._id }, { $set: { status: 'CANCELLED' } });
    await db.invoices.updateOne({ _id: invoice._id }, { $set: { state: 'VOID', live: false } });
    const closed = await invoke();
    expect(closed.status).toBe(200);
    const closedBody: unknown = await closed.json();
    expect(await (await invoke()).json()).toEqual(closedBody);
    expect((await invoke('admin', target.version + 1)).status).toBe(409);
    const stored = await db.terms.findById(id).lean().orFail();
    expect(stored).toMatchObject({ status: 'CLOSED', closedBy: admin._id });
    expect(stored.closedAt).toBeInstanceOf(Date);
    expect(await db.audit.countDocuments({ entityId: target._id, action: 'terms.close' })).toBe(1);
    const sectionId = String(section._id);
    expect(
      (
        await patchPolicy.PATCH(
          await request(`policies/${String(target.policyId)}`, 'admin', {
            method: 'PATCH',
            body: { creditCap: 25 },
          }),
          context(String(target.policyId)),
        )
      ).status,
    ).toBe(409);
    const checkLocked = async (response: Response) => {
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ error: { code: 'TERM_LOCKED' } });
    };
    await checkLocked(
      await editDraft.PATCH(
        await request(`invoices/${String(invoice._id)}/draft`, 'admin', {
          method: 'PATCH',
          version: invoice.version,
          body: { lines: [{ label: 'Fee', amountMinor: 100 }] },
        }),
        context(String(invoice._id)),
      ),
    );
    const planItems = ['QUIZ', 'ASSIGNMENT', 'MIDTERM', 'FINAL'].map((group) => ({
      key: group.toLowerCase(),
      group,
      name: group,
      maximum: '100',
      weight: '25',
    }));
    await checkLocked(
      await planRoute.PUT(
        await request(`offerings/${sectionId}/assessment-plan`, 'teacher.ali', {
          method: 'PUT',
          body: { items: planItems },
        }),
        context(sectionId),
      ),
    );
    const meeting = await db.meetings.create({
      offeringId: section._id,
      slotId: slot._id,
      date: '2030-01-01',
      teacherId: section.teacherId,
    });
    const sheetRequest = await request(
      `attendance/meetings/${String(meeting._id)}/entries`,
      'teacher.ali',
      {
        method: 'PUT',
        body: {
          version: 1,
          entries: [{ enrollmentId: String(registration._id), status: 'PRESENT' }],
        },
      },
    );
    sheetRequest.headers.set('Idempotency-Key', randomUUID());
    await checkLocked(await sheet.PUT(sheetRequest, context(String(meeting._id))));
    const previous = await db.results.findOne().lean().orFail();
    const result = await db.results.create({
      enrollmentId: registration._id,
      offeringId: section._id,
      studentId: student._id,
      termId: target._id,
      publicationNo: 1,
      items: previous.items,
      total: previous.total,
      letter: previous.letter,
      points: previous.points,
      credits: section.credits,
      policyId: target.policyId,
      publishedAt: mongoose.now(),
      current: true,
    });
    await checkLocked(
      await reopen.POST(
        await request(`results/${String(result._id)}/reopen`, 'admin', {
          body: { reason: 'Review' },
        }),
        context(String(result._id)),
      ),
    );
    await checkLocked(
      await template.POST(
        await request('finance/templates', 'admin', {
          body: {
            programId: String(section.programId),
            termId: id,
            lines: [{ label: 'Fee', amountMinor: 100 }],
          },
        }),
      ),
    );
    await checkLocked(
      await draft.POST(
        await request('invoices/drafts', 'admin', {
          body: { studentId: String(student._id), termId: id },
        }),
      ),
    );
    await checkLocked(
      await attendance.POST(
        await request('attendance/meetings', 'teacher.ali', {
          body: { offeringId: sectionId, slotId: String(slot._id), date: '2030-01-01' },
        }),
      ),
    );
    await checkLocked(
      await calendar.POST(
        await request('calendar/slots', 'admin', {
          body: {
            offeringId: sectionId,
            roomId: String(slot.roomId),
            kind: 'CLASS',
            weekday: 1,
            startMin: 600,
            endMin: 660,
            effectiveFrom: '2030-01-01',
            effectiveTo: '2030-06-01',
          },
        }),
      ),
    );
    await checkLocked(
      await marks.PUT(
        await request(`offerings/${sectionId}/marks`, 'teacher.ali', {
          method: 'PUT',
          body: { scores: [{ enrollmentId: String(student._id), itemKey: 'quiz', score: '1' }] },
        }),
        context(sectionId),
      ),
    );
    const releaseReq = await request(`offerings/${sectionId}/results/publish`, 'teacher.ali', {
      body: { version: 1 },
    });
    releaseReq.headers.set('Idempotency-Key', randomUUID());
    await checkLocked(await publish.POST(releaseReq, context(sectionId)));
    const enrollmentReq = await request('enrollments', 'student01', {
      body: { offeringId: sectionId },
    });
    enrollmentReq.headers.set('Idempotency-Key', randomUUID());
    await checkLocked(await enrollment.POST(enrollmentReq));
  } finally {
    await db.terms.updateOne({ _id: active._id }, { $set: { status: 'ACTIVE' } });
  }
});
