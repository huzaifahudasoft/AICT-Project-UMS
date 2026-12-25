import { randomUUID } from 'node:crypto';
import { beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { PUT as marks } from '@/app/api/v1/offerings/[id]/marks/route';
import { POST as publish } from '@/app/api/v1/offerings/[id]/results/publish/route';
import { POST as reopen } from '@/app/api/v1/results/[id]/reopen/route';
import { GET as list } from '@/app/api/v1/results/route';
import { GET as my } from '@/app/api/v1/results/my/route';
import { GET as transcript } from '@/app/api/v1/results/transcript/[studentId]/route';
import { models as db } from '@/lib/db/modelRegistry';
import { demoApi } from '../helpers/demoApi';
const request = demoApi('results-test');
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const studentContext = (studentId: string) => ({ params: Promise.resolve({ studentId }) });
let offeringId: string;
let resultId: string;
let enrollmentId: string;
let studentId: string;
let peerId: string;
const resultSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      offeringId: z.string(),
      total: z.string(),
      letter: z.string(),
      points: z.string(),
    }),
  ),
});
const transcriptSchema = z.object({
  data: z.object({
    cgpa: z.string(),
    terms: z.array(z.object({ termCode: z.string(), gpa: z.string(), status: z.string() })),
  }),
});
beforeAll(async () => {
  const course = await db.courses.findOne({ code: 'CS201' }).lean().orFail();
  const offering = await db.offerings.findOne({ courseId: course._id }).lean().orFail();
  offeringId = String(offering._id);
  const user = await db.users.findOne({ email: 'student01@example.test' }).lean().orFail();
  studentId = String(user._id);
  peerId = String(
    (await db.users.findOne({ email: 'student02@example.test' }).lean().orFail())._id,
  );
  const enrollment = await db.enrollments.findOne({ offeringId, studentId }).lean().orFail();
  enrollmentId = String(enrollment._id);
  resultId = String(
    (await db.results.findOne({ enrollmentId, current: true }).lean().orFail())._id,
  );
});
async function getTranscript(user = 'student01', id = studentId) {
  return transcript(await request(`results/transcript/${id}`, user), studentContext(id));
}
async function release(version: number, key: string | null = randomUUID(), user = 'teacher.ali') {
  const req = await request(`offerings/${offeringId}/results/publish`, user, { body: { version } });
  if (key) req.headers.set('Idempotency-Key', key);
  return publish(req, context(offeringId));
}
async function reopenResult(id: string, user = 'admin', reason = 'Check marking') {
  return reopen(await request(`results/${id}/reopen`, user, { body: { reason } }), context(id));
}
async function readResult() {
  return resultSchema
    .parse(await (await my(await request('results/my', 'student01'))).json())
    .data.find((r) => r.offeringId === offeringId);
}
it('T06: publishes atomically, preserves visible snapshots during reopen, and calculates GPA and CGPA', async () => {
  const worked = transcriptSchema.parse(await (await getTranscript()).json()).data;
  expect(worked.cgpa).toBe('3.36');
  expect(worked.terms.find((t) => t.termCode === 'SPRING-2026')?.gpa).toBe('3.58');
  expect(await readResult()).toMatchObject({ total: '79.00', letter: 'B+', points: '3.30' });
  expect((await reopenResult(resultId)).status).toBe(200);
  const plan = await db.plans.findOne({ offeringId }).lean().orFail();
  const missing = await db.marks.findOne({ enrollmentId, itemKey: 'quiz' }).lean().orFail();
  await db.marks.deleteOne({ _id: missing._id });
  const incomplete = await release(plan.version);
  expect(incomplete.status).toBe(409);
  expect(await incomplete.json()).toMatchObject({
    error: { code: 'INCOMPLETE_MARKS', incompleteCount: 1 },
  });
  await db.marks.create(missing);
  expect((await release(plan.version, null)).status).toBe(428);
  const key = randomUUID();
  const first = await release(plan.version, key);
  expect(first.status).toBe(200);
  const firstBody: unknown = await first.json();
  const replay = await release(plan.version, key);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(firstBody);
  expect((await release(plan.version + 1, key)).status).toBe(409);
  const published = await readResult();
  expect(published).toMatchObject({ total: '79.00', letter: 'B+', points: '3.30' });
  if (!published) throw new Error('Result missing');
  const outbox = await db.outbox.find({ kind: 'RESULTS_PUBLISHED' }).lean();
  expect(outbox).toHaveLength(9);
  expect(JSON.stringify(outbox)).not.toMatch(/79\.00|B\+|3\.30/);
  expect((await reopenResult(published.id)).status).toBe(200);
  const edit = await request(`offerings/${offeringId}/marks`, 'teacher.ali', {
    method: 'PUT',
    body: { scores: [{ enrollmentId, itemKey: 'quiz', score: '9' }] },
  });
  expect((await marks(edit, context(offeringId))).status).toBe(200);
  expect(await readResult()).toMatchObject({ id: published.id, total: '79.00' });
  expect(transcriptSchema.parse(await (await getTranscript()).json()).data.cgpa).toBe('3.36');
  const nextPlan = await db.plans.findOne({ offeringId }).lean().orFail();
  expect((await release(nextPlan.version)).status).toBe(200);
  expect(await readResult()).toMatchObject({ total: '80.00', letter: 'A−', points: '3.70' });
  expect(await db.results.countDocuments({ enrollmentId, current: true })).toBe(1);
});
it('T13: prevents Staff and peer transcript access and forbids Admin marking', async () => {
  expect((await getTranscript('student01', peerId)).status).toBe(403);
  expect((await getTranscript('teacher.ali')).status).toBe(403);
  expect((await getTranscript('staff.registrar')).status).toBe(403);
  expect((await list(await request('results', 'staff.registrar'))).status).toBe(403);
  const req = await request(`offerings/${offeringId}/marks`, 'admin', {
    method: 'PUT',
    body: { scores: [{ enrollmentId, itemKey: 'quiz', score: '9' }] },
  });
  expect((await marks(req, context(offeringId))).status).toBe(403);
  expect((await release(1, randomUUID(), 'admin')).status).toBe(403);
});

it('marks an incomplete term provisional and excludes withdrawn attempts', async () => {
  const course = await db.courses.findOne({ code: 'CS202' }).lean().orFail();
  const offering = await db.offerings.findOne({ courseId: course._id }).lean().orFail();
  const enrollment = await db.enrollments
    .findOne({ offeringId: offering._id, studentId })
    .lean()
    .orFail();
  const result = await db.results
    .findOne({ enrollmentId: enrollment._id, current: true })
    .lean()
    .orFail();
  await db.results.updateOne({ _id: result._id }, { $set: { current: false } });
  const provisional = transcriptSchema.parse(await (await getTranscript()).json()).data;
  expect(provisional.terms.find((t) => t.termCode === 'SPRING-2026')).toMatchObject({
    status: 'PROVISIONAL',
    gpa: '3.70',
  });
  await db.results.updateOne({ _id: result._id }, { $set: { current: true } });
  await db.enrollments.updateOne(
    { _id: enrollment._id },
    { $set: { status: 'WITHDRAWN', withdrawnAt: new Date() } },
  );
  const own = resultSchema.parse(
    await (await my(await request('results/my', 'student01'))).json(),
  ).data;
  expect(own.some((r) => r.offeringId === String(offering._id))).toBe(false);
  await db.enrollments.updateOne(
    { _id: enrollment._id },
    { $set: { status: 'ENROLLED' }, $unset: { withdrawnAt: 1 } },
  );
});
