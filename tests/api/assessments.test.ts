import { beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { GET as planGet } from '@/app/api/v1/assessment-plans/route';
import { PUT as planPut } from '@/app/api/v1/offerings/[id]/assessment-plan/route';
import { GET as marksGet, PUT as marksPut } from '@/app/api/v1/offerings/[id]/marks/route';
import { models as db } from '@/lib/db/modelRegistry';
import { demoApi } from '../helpers/demoApi';
const request = demoApi('assessments-test');
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const valid = {
  items: [
    { key: 'quiz-1', name: 'Quiz 1', group: 'QUIZ', maximum: '10', weight: '10' },
    { key: 'assignment-1', name: 'Assignment 1', group: 'ASSIGNMENT', maximum: '20', weight: '20' },
    { key: 'midterm', name: 'Midterm', group: 'MIDTERM', maximum: '30', weight: '30' },
    { key: 'final', name: 'Final', group: 'FINAL', maximum: '40', weight: '40' },
  ],
};
let id: string;
let enrollmentId: string;
let foreign: string;
beforeAll(async () => {
  const course = await db.courses.findOne({ code: 'CS202' }).lean().orFail();
  const offering = await db.offerings.findOne({ courseId: course._id }).lean().orFail();
  id = String(offering._id);
  const enrollment = await db.enrollments.findOne({ offeringId: id }).lean().orFail();
  enrollmentId = String(enrollment._id);
  foreign = String(
    (
      await db.enrollments
        .findOne({ offeringId: { $ne: id } })
        .lean()
        .orFail()
    )._id,
  );
  await db.marks.deleteMany({ offeringId: id });
  await db.plans.deleteMany({ offeringId: id });
});
async function putPlan(body: object, user = 'teacher.ali') {
  return planPut(
    await request(`offerings/${id}/assessment-plan`, user, { method: 'PUT', body }),
    context(id),
  );
}
async function putMarks(scores: object[], user = 'teacher.ali') {
  return marksPut(
    await request(`offerings/${id}/marks`, user, { method: 'PUT', body: { scores } }),
    context(id),
  );
}
const getMarks = async (user = 'teacher.ali') =>
  marksGet(await request(`offerings/${id}/marks`, user), context(id));
const cell = (itemKey: string, score: string | null, owner = enrollmentId) => ({
  enrollmentId: owner,
  itemKey,
  score,
});
it('F06: validates all groups and exact decimal weights, locks after zero and requires complete roster', async () => {
  expect((await putPlan({ items: valid.items.slice(0, 3) })).status).toBe(422);
  expect(
    (
      await putPlan({
        items: valid.items.map((item) => (item.key === 'final' ? { ...item, weight: '35' } : item)),
      })
    ).status,
  ).toBe(422);
  expect((await putPlan({ ...valid, extra: true })).status).toBe(422);
  expect(
    (
      await putPlan({
        items: valid.items.map((item) => (item.key === 'final' ? { ...item, weight: '' } : item)),
      })
    ).status,
  ).toBe(422);
  expect(
    (
      await putPlan({
        items: valid.items.map((item) =>
          item.key === 'final' ? { ...item, name: 'Quiz 1' } : item,
        ),
      })
    ).status,
  ).toBe(422);
  expect((await putPlan(valid)).status).toBe(200);
  expect((await putMarks([cell('quiz-1', '0')])).status).toBe(200);
  expect((await putPlan(valid)).status).toBe(409);
  const plan = await planGet(await request(`assessment-plans?offeringId=${id}`, 'admin'));
  expect(plan.status).toBe(200);
  expect(JSON.stringify(await plan.json())).not.toContain('score');
  const incomplete = z
    .object({
      data: z.object({
        completeRoster: z.boolean(),
        rows: z.array(
          z.object({
            total: z.string().nullable(),
            scores: z.array(z.object({ score: z.string().nullable() })),
          }),
        ),
      }),
    })
    .parse(await (await getMarks()).json()).data;
  expect(incomplete.completeRoster).toBe(false);
  expect(incomplete.rows[0]?.scores[0]?.score).toBe('0.00');
  expect(incomplete.rows[0]?.total).toBeNull();
  for (const score of ['11', '-1', 'NaN'])
    expect((await putMarks([cell('quiz-1', score)])).status).toBe(422);
  expect((await putMarks([cell('unknown', '1')])).status).toBe(422);
  expect((await putMarks([cell('quiz-1', '1', foreign)])).status).toBe(422);
  const complete = await putMarks([
    cell('assignment-1', '20'),
    cell('midterm', '30'),
    cell('final', '40'),
  ]);
  expect(complete.status).toBe(200);
  expect(await complete.json()).toMatchObject({ data: { saved: 3, completeRoster: true } });
  const grid = z
    .object({ data: z.object({ rows: z.array(z.object({ total: z.string().nullable() })) }) })
    .parse(await (await getMarks()).json());
  expect(grid.data.rows[0]?.total).toBe('90.00');
  expect((await putMarks([cell('quiz-1', null)])).status).toBe(200);
  expect(
    z
      .object({ data: z.object({ completeRoster: z.boolean() }) })
      .parse(await (await getMarks()).json()).data.completeRoster,
  ).toBe(false);
});
it('enforces read and write separation for marks and plans', async () => {
  for (const user of ['admin', 'staff.registrar', 'student01', 'teacher.sara']) {
    expect((await getMarks(user)).status).toBe(403);
    expect((await putMarks([cell('quiz-1', '1')], user)).status).toBe(403);
    expect((await putPlan(valid, user)).status).toBe(403);
  }
  expect(
    (await planGet(await request(`assessment-plans?offeringId=${id}`, 'staff.registrar'))).status,
  ).toBe(403);
});
it('rejects withdrawn roster cells and closed term writes without changing marks', async () => {
  const row = await db.enrollments.findById(enrollmentId).lean().orFail();
  await db.enrollments.updateOne(
    { _id: row._id },
    { $set: { status: 'WITHDRAWN', withdrawnAt: new Date() } },
  );
  expect((await putMarks([cell('quiz-1', '1')])).status).toBe(422);
  await db.enrollments.updateOne(
    { _id: row._id },
    { $set: { status: 'ENROLLED' }, $unset: { withdrawnAt: 1 } },
  );
  await db.terms.updateOne({ _id: row.termId }, { $set: { status: 'CLOSED' } });
  expect((await putMarks([cell('quiz-1', '1')])).status).toBe(409);
  expect((await putPlan(valid)).status).toBe(409);
  await db.terms.updateOne({ _id: row.termId }, { $set: { status: 'ACTIVE' } });
});
