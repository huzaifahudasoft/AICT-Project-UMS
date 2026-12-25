import { randomUUID } from 'node:crypto';
import { beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { POST as create, GET as list } from '@/app/api/v1/cases/route';
import { GET as detail } from '@/app/api/v1/cases/[id]/route';
import { POST as event } from '@/app/api/v1/cases/[id]/events/route';
import { PATCH as triage } from '@/app/api/v1/cases/[id]/triage/route';
import { POST as decide } from '@/app/api/v1/cases/[id]/decide/route';
import { POST as withdrawal } from '@/app/api/v1/enrollments/[id]/withdrawal/route';
import { models as db } from '@/lib/db/modelRegistry';
import { demoApi } from '../helpers/demoApi';
const request = demoApi('cases-test');
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const data = z.object({
  data: z.object({ id: z.string(), version: z.number(), status: z.string() }),
});
let id: string, staff: string, peer: string, enrollment: string, offering: string;
async function decision(
  caseId: string,
  user: string,
  body: object,
  key: string | null = randomUUID(),
  version?: number,
) {
  const req = await request(`cases/${caseId}/decide`, user, {
    body,
    ...(version !== undefined && { version }),
  });
  if (key) req.headers.set('Idempotency-Key', key);
  return decide(req, ctx(caseId));
}
async function update(caseId: string, user: string, body: object, version?: number) {
  return triage(
    await request(`cases/${caseId}/triage`, user, {
      method: 'PATCH',
      body,
      ...(version !== undefined && { version }),
    }),
    ctx(caseId),
  );
}
beforeAll(async () => {
  staff = String(
    (await db.users.findOne({ email: 'staff.registrar@example.test' }).lean().orFail())._id,
  );
  peer = String((await db.users.findOne({ email: 'student12@example.test' }).lean().orFail())._id);
  const student = await db.users.findOne({ email: 'student03@example.test' }).lean().orFail();
  const course = await db.courses.findOne({ code: 'CS203' }).lean().orFail();
  const section = await db.offerings.findOne({ courseId: course._id }).lean().orFail();
  offering = String(section._id);
  await db.offerings.updateOne({ _id: section._id }, { $set: { occupied: 1 } });
  enrollment = String(
    (
      await db.enrollments.create({
        studentId: student._id,
        offeringId: section._id,
        termId: section.termId,
        courseId: section.courseId,
        status: 'ENROLLED',
        enrolledAt: section.createdAt,
      })
    )._id,
  );
});
it('T13 correction, scope, internal note privacy, student reply and idempotent approval', async () => {
  const body = {
    type: 'INFO_CORRECTION',
    subject: 'Update contact',
    details: 'Please correct my details',
    changes: { fullName: 'Updated Student', phone: '03001234567', address: 'New address' },
  };
  expect(
    (
      await create(
        await request('cases', 'student03', { body: { ...body, changes: { role: 'ADMIN' } } }),
      )
    ).status,
  ).toBe(422);
  expect(
    (await create(await request('cases', 'student03', { body: { ...body, changes: {} } }))).status,
  ).toBe(422);
  const created = await create(await request('cases', 'student03', { body }));
  expect(created.status).toBe(201);
  const first = data.parse(await created.json()).data;
  id = first.id;
  expect((await list(await request('cases', 'teacher.ali'))).status).toBe(403);
  expect((await detail(await request(`cases/${id}`, 'student12'), ctx(id))).status).toBe(404);
  expect((await detail(await request(`cases/${id}`, 'staff.finance'), ctx(id))).status).toBe(403);
  expect(
    (
      await list(
        await request(
          `cases?departmentId=${String((await db.users.findById(peer).lean().orFail()).departmentId)}`,
          'staff.registrar',
        ),
      )
    ).status,
  ).toBe(403);
  expect((await update(id, 'staff.registrar', { status: 'REVIEW' })).status).toBe(428);
  expect(
    (await update(id, 'staff.registrar', { status: 'REVIEW' }, first.version + 1)).status,
  ).toBe(412);
  expect((await update(id, 'staff.registrar', { assigneeId: peer }, first.version)).status).toBe(
    422,
  );
  const assigned = await update(
    id,
    'staff.registrar',
    {
      status: 'REVIEW',
      assigneeId: staff,
      visibility: 'INTERNAL',
      note: 'Private triage information',
    },
    first.version,
  );
  expect(assigned.status).toBe(200);
  const version = data.parse(await assigned.json()).data.version;
  const internal = await event(
    await request(`cases/${id}/events`, 'staff.registrar', {
      body: { text: 'Private second note', visibility: 'INTERNAL' },
    }),
    ctx(id),
  );
  expect(internal.status).toBe(201);
  const studentView = await detail(await request(`cases/${id}`, 'student03'), ctx(id));
  const raw = JSON.stringify(await studentView.json());
  expect(raw).not.toContain('Private');
  expect(raw).not.toContain('assigneeId');
  const adminView = await detail(await request(`cases/${id}`, 'admin'), ctx(id));
  expect(JSON.stringify(await adminView.json())).toContain('Private second note');
  expect(
    (
      await event(
        await request(`cases/${id}/events`, 'student03', {
          body: { text: 'Hidden', visibility: 'INTERNAL' },
        }),
        ctx(id),
      )
    ).status,
  ).toBe(403);
  expect((await decision(id, 'staff.registrar', { decision: 'APPROVE', version })).status).toBe(
    403,
  );
  const needs = await update(
    id,
    'staff.registrar',
    { status: 'NEEDS_INFO', visibility: 'PUBLIC', note: 'Please clarify' },
    version + 1,
  );
  expect(needs.status).toBe(200);
  const reply = await event(
    await request(`cases/${id}/events`, 'student03', {
      body: { text: 'Here is the information', visibility: 'PUBLIC' },
    }),
    ctx(id),
  );
  expect(reply.status).toBe(201);
  const after = data.parse(await reply.json()).data;
  expect(after.status).toBe('PENDING');
  const key = randomUUID();
  expect(
    (await decision(id, 'admin', { decision: 'APPROVE', version: after.version }, null)).status,
  ).toBe(428);
  const accepted = await decision(
    id,
    'admin',
    { decision: 'APPROVE', version: after.version },
    key,
  );
  expect(accepted.status).toBe(200);
  const result: unknown = await accepted.json();
  expect(
    await (
      await decision(id, 'admin', { decision: 'APPROVE', version: after.version }, key)
    ).json(),
  ).toEqual(result);
  expect(
    (
      await decision(
        id,
        'admin',
        { decision: 'REJECT', note: 'Changed', version: after.version },
        key,
      )
    ).status,
  ).toBe(409);
  expect(
    (await decision(id, 'admin', { decision: 'APPROVE', version: after.version })).status,
  ).toBe(409);
  expect(await db.users.findOne({ email: 'student03@example.test' }).lean()).toMatchObject({
    fullName: 'Updated Student',
    phone: '03001234567',
    address: 'New address',
  });
  expect(await db.outbox.countDocuments({ kind: 'CASE_UPDATED', resourceId: id })).toBe(2);
});
it('withdrawal approval releases exactly one seat and leaves historical enrollment', async () => {
  const created = await withdrawal(
    await request(`enrollments/${enrollment}/withdrawal`, 'student03', {
      body: { subject: 'Withdraw', details: 'Schedule conflict' },
    }),
    ctx(enrollment),
  );
  expect(created.status).toBe(201);
  const parsed = z.object({ data: z.object({ id: z.string() }) }).parse(await created.json()).data;
  const key = randomUUID();
  const approved = await decision(parsed.id, 'admin', { decision: 'APPROVE', version: 1 }, key);
  expect(approved.status).toBe(200);
  expect(
    (await decision(parsed.id, 'admin', { decision: 'APPROVE', version: 1 }, key)).status,
  ).toBe(200);
  expect((await decision(parsed.id, 'admin', { decision: 'APPROVE', version: 1 })).status).toBe(
    409,
  );
  expect(await db.enrollments.findById(enrollment).lean()).toMatchObject({ status: 'WITHDRAWN' });
  expect(await db.offerings.findById(offering).lean()).toMatchObject({ occupied: 0 });
  expect(
    await db.outbox.countDocuments({ resourceId: parsed.id, kind: 'WITHDRAWAL_APPROVED' }),
  ).toBe(1);
});
it('rejections preserve profile and published-result withdrawals cannot execute', async () => {
  const created = await create(
    await request('cases', 'student12', {
      body: {
        type: 'INFO_CORRECTION',
        subject: 'Contact',
        details: 'Please update',
        changes: { address: 'Never applied' },
      },
    }),
  );
  const row = data.parse(await created.json()).data;
  expect(
    (await decision(row.id, 'admin', { decision: 'REJECT', version: row.version })).status,
  ).toBe(422);
  expect(
    (
      await decision(row.id, 'admin', {
        decision: 'REJECT',
        note: 'Insufficient details',
        version: row.version,
      })
    ).status,
  ).toBe(200);
  expect((await db.users.findById(peer).lean().orFail()).address).not.toBe('Never applied');
  const published = await db.results.findOne({ current: true }).lean().orFail();
  const enrolled = await db.enrollments.findById(published.enrollmentId).lean().orFail();
  const section = await db.offerings.findById(enrolled.offeringId).lean().orFail();
  const blocked = await db.cases.create({
    caseNo: 'CASE-BLOCKED-TEST',
    studentId: enrolled.studentId,
    departmentId: section.departmentId,
    type: 'WITHDRAWAL',
    subject: 'Withdraw',
    details: 'Request',
    enrollmentId: enrolled._id,
    status: 'PENDING',
  });
  expect(
    (
      await decision(String(blocked._id), 'admin', {
        decision: 'APPROVE',
        version: blocked.version,
      })
    ).status,
  ).toBe(409);
  expect((await db.enrollments.findById(enrolled._id).lean().orFail()).status).toBe('ENROLLED');
});

it('rejects tampered privileged changes and locks withdrawal execution in closed terms', async () => {
  const created = await create(
    await request('cases', 'student12', {
      body: {
        type: 'INFO_CORRECTION',
        subject: 'Contact',
        details: 'Update',
        changes: { phone: '123' },
      },
    }),
  );
  const target = data.parse(await created.json()).data;
  const stored = await db.cases.findById(target.id).lean().orFail();
  await db.cases.collection.updateOne(
    { _id: stored._id },
    { $set: { changes: { phone: '123', role: 'ADMIN' } } },
    { bypassDocumentValidation: true },
  );
  expect(
    (await decision(target.id, 'admin', { decision: 'APPROVE', version: target.version })).status,
  ).toBe(422);
  expect((await db.users.findById(peer).lean().orFail()).role).toBe('STUDENT');
  const term = await db.terms.findOne({ code: 'SPRING-2026' }).lean().orFail();
  const blocked = await db.cases.create({
    caseNo: 'CASE-CLOSED-TEST',
    studentId: (await db.enrollments.findById(enrollment).lean().orFail()).studentId,
    departmentId: (await db.offerings.findById(offering).lean().orFail()).departmentId,
    type: 'WITHDRAWAL',
    subject: 'Withdraw',
    details: 'Request',
    enrollmentId: enrollment,
    status: 'PENDING',
  });
  await db.terms.updateOne({ _id: term._id }, { $set: { status: 'CLOSED' } });
  const response = await decision(String(blocked._id), 'admin', {
    decision: 'APPROVE',
    version: blocked.version,
  });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: { code: 'TERM_LOCKED' } });
});
