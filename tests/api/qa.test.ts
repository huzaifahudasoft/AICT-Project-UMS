import { beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { GET as list, POST as create } from '@/app/api/v1/qa/forms/route';
import { GET as detail, PATCH as update } from '@/app/api/v1/qa/forms/[id]/route';
import { POST as submit } from '@/app/api/v1/qa/forms/[id]/responses/route';
import { GET as summary } from '@/app/api/v1/qa/forms/[id]/summary/route';
import { models as db } from '@/lib/db/modelRegistry';
import { demoApi } from '../helpers/demoApi';
const request = demoApi('qa-test');
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const meta = z.object({ data: z.object({ id: z.string(), version: z.number() }) });
let id: string, offeringId: string, priorId: string, ownStudent: string;
const questions = [
  { key: 'clarity', label: 'Clarity' },
  { key: 'support', label: 'Support' },
];
const ratings = [
  { key: 'clarity', value: 4 },
  { key: 'support', value: 5 },
];
beforeAll(async () => {
  const course = await db.courses.findOne({ code: 'CS201' }).lean().orFail();
  offeringId = String((await db.offerings.findOne({ courseId: course._id }).lean().orFail())._id);
  priorId = String((await db.qaForms.findOne().lean().orFail())._id);
  ownStudent = String(
    (await db.users.findOne({ email: 'student01@example.test' }).lean().orFail())._id,
  );
});
async function answer(user: string, body: object = { ratings }) {
  return submit(await request(`qa/forms/${id}/responses`, user, { body }), ctx(id));
}
async function aggregate(user: string, formId = id) {
  return summary(await request(`qa/forms/${formId}/summary`, user), ctx(formId));
}
it('creates one form, validates metadata, scope, privacy, and frozen questions', async () => {
  const opensAt = new Date(Date.now() + 3600_000).toISOString();
  const closesAt = new Date(Date.now() + 7200_000).toISOString();
  const body = { offeringId, opensAt, closesAt, questions, minimum: 5 };
  expect(
    (await create(await request('qa/forms', 'admin', { body: { ...body, minimum: 4 } }))).status,
  ).toBe(422);
  expect(
    (
      await create(
        await request('qa/forms', 'admin', {
          body: { ...body, questions: [questions[0], questions[0]] },
        }),
      )
    ).status,
  ).toBe(422);
  expect((await create(await request('qa/forms', 'staff.registrar', { body }))).status).toBe(403);
  const created = await create(await request('qa/forms', 'admin', { body }));
  expect(created.status).toBe(201);
  const record = meta.parse(await created.json()).data;
  id = record.id;
  expect((await create(await request('qa/forms', 'admin', { body }))).status).toBe(409);
  expect(
    (
      await update(
        await request(`qa/forms/${id}`, 'admin', { method: 'PATCH', body: { minimum: 6 } }),
        ctx(id),
      )
    ).status,
  ).toBe(428);
  const edited = await update(
    await request(`qa/forms/${id}`, 'admin', {
      method: 'PATCH',
      body: { minimum: 5 },
      version: record.version,
    }),
    ctx(id),
  );
  expect(edited.status).toBe(200);
  expect((await detail(await request(`qa/forms/${id}`, 'teacher.sara'), ctx(id))).status).toBe(403);
  expect((await list(await request('qa/forms', 'staff.registrar'))).status).toBe(403);
  expect((await detail(await request(`qa/forms/${id}`, 'student12'), ctx(id))).status).toBe(403);
  expect((await aggregate('student01')).status).toBe(403);
  expect((await aggregate('teacher.ali')).status).toBe(409);
  expect((await answer('student01')).status).toBe(409);
  await db.qaForms.updateOne(
    { _id: id },
    {
      $set: { opensAt: new Date(Date.now() - 3600_000), closesAt: new Date(Date.now() + 3600_000) },
    },
  );
  expect(
    (
      await update(
        await request(`qa/forms/${id}`, 'admin', {
          method: 'PATCH',
          body: { questions },
          version: record.version + 1,
        }),
        ctx(id),
      )
    ).status,
  ).toBe(409);
  expect((await answer('student12')).status).toBe(403);
  for (const invalid of [
    [ratings[0]],
    [ratings[0], ratings[0]],
    [ratings[0], { key: 'unknown', value: 2 }],
    [{ key: 'clarity', value: 6 }, ratings[1]],
  ])
    expect((await answer('student01', { ratings: invalid })).status).toBe(422);
}, 30000);
it('T09 participation and anonymous responses are unlinked, suppress until five, then aggregate', async () => {
  const beforeAudit = await db.audit.countDocuments({ entity: 'qaForms' });
  const beforeOutbox = await db.outbox.countDocuments();
  for (const user of ['student01', 'student02', 'student03', 'student04']) {
    const result = await answer(user);
    expect(result.status).toBe(201);
    expect(await result.json()).toMatchObject({ data: { formId: id, submitted: true } });
  }
  const repeat = await answer('student01');
  expect(repeat.status).toBe(409);
  expect(await repeat.json()).toMatchObject({ error: { code: 'DUPLICATE' } });
  expect(await db.audit.countDocuments({ entity: 'qaForms' })).toBe(beforeAudit);
  expect(await db.audit.countDocuments({ entity: { $in: ['qaAnswers', 'qaParticipation'] } })).toBe(
    0,
  );
  expect(await db.outbox.countDocuments()).toBe(beforeOutbox);
  const stored = await db.qaAnswers.find({ formId: id }).lean();
  expect(stored).toHaveLength(4);
  for (const row of stored) {
    expect(Object.keys(row).sort()).toEqual(['_id', 'formId', 'ratings']);
    expect(row._id).toMatch(/^[\da-f-]{36}$/);
    expect(JSON.stringify(row)).not.toContain(ownStudent);
  }
  const participation = await db.qaParticipation
    .findOne({ formId: id, studentId: ownStudent })
    .lean()
    .orFail();
  expect(JSON.stringify(participation)).not.toContain(String(stored[0]?._id));
  const studentForm = await detail(await request(`qa/forms/${id}`, 'student01'), ctx(id));
  expect(await studentForm.json()).toMatchObject({ data: { submitted: true, status: 'OPEN' } });
  await db.qaForms.updateOne({ _id: id }, { $set: { closesAt: new Date(Date.now() - 1000) } });
  const suppressed = await aggregate('admin');
  expect(suppressed.status).toBe(200);
  expect(await suppressed.json()).toMatchObject({
    data: { suppressed: true, responseCount: null, averages: null, distribution: null },
  });
  expect((await answer('student05')).status).toBe(409);
  await db.qaForms.updateOne({ _id: id }, { $set: { closesAt: new Date(Date.now() + 3600_000) } });
  expect(
    (
      await answer('student05', {
        ratings: [
          { key: 'clarity', value: 5 },
          { key: 'support', value: 4 },
        ],
      })
    ).status,
  ).toBe(201);
  await db.qaForms.updateOne({ _id: id }, { $set: { closesAt: new Date(Date.now() - 1000) } });
  const result = await aggregate('teacher.ali');
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({
    data: {
      suppressed: false,
      responseCount: 5,
      averages: { clarity: '4.20', support: '4.80' },
      counts: { clarity: 5, support: 5 },
      distribution: { clarity: { '4': 4, '5': 1 } },
    },
  });
  expect((await aggregate('teacher.sara')).status).toBe(403);
  expect((await aggregate('staff.registrar')).status).toBe(403);
  const seed = await aggregate('admin', priorId);
  expect(seed.status).toBe(200);
  expect(await seed.json()).toMatchObject({ data: { suppressed: false, responseCount: 5 } });
}, 30000);
