import { randomUUID } from 'node:crypto';
import { beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { POST as create } from '@/app/api/v1/attendance/meetings/route';
import { PUT as save } from '@/app/api/v1/attendance/meetings/[id]/entries/route';
import { GET as my } from '@/app/api/v1/attendance/my/route';
import { GET as report } from '@/app/api/v1/attendance/sections/[id]/report/route';
import { GET as sections } from '@/app/api/v1/attendance/sections/route';
import { models as db } from '@/lib/db/modelRegistry';
import { campusToUtc, expandWeeklySlots, utcToCampus } from '@/lib/time';
import { demoApi } from '../helpers/demoApi';

const request = demoApi('attendance-test');
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const response = z.object({
  data: z.object({
    id: z.string(),
    version: z.number(),
    roster: z.array(z.object({ enrollmentId: z.string(), studentId: z.string() })),
  }),
});
const mine = z.object({
  data: z.array(
    z.object({
      enrollmentId: z.string(),
      percentage: z.string().nullable(),
      isShortAttendance: z.boolean(),
      totalMeetings: z.number(),
    }),
  ),
});
let offeringId: string;
let slotId: string;
let dates: string[];
let studentId: string;
let lateId: string;
beforeAll(async () => {
  const teacher = await db.users.findOne({ email: 'teacher.ali@example.test' }).lean().orFail();
  const offering = await db.offerings
    .findOne({ teacherId: teacher._id, occupied: 9 })
    .lean()
    .orFail();
  const slot = await db.slots
    .findOne({ offeringId: offering._id, kind: 'CLASS', status: 'PUBLISHED' })
    .lean()
    .orFail();
  if (!slot.weekday) throw new Error('Missing weekday');
  dates = expandWeeklySlots({
    weekday: slot.weekday,
    effectiveFrom: slot.effectiveFrom,
    effectiveTo: slot.effectiveTo,
  })
    .filter((date) => date <= utcToCampus(new Date()).date)
    .slice(-5);
  if (dates.length !== 5 || !dates[0] || !dates[1]) throw new Error('Missing dates');
  const seeded = await db.meetings.find({ offeringId: offering._id }).lean();
  await db.attendance.deleteMany({ meetingId: { $in: seeded.map((m) => m._id) } });
  await db.meetings.deleteMany({ offeringId: offering._id });
  offeringId = String(offering._id);
  slotId = String(slot._id);
  await db.enrollments.updateMany(
    { offeringId },
    { $set: { enrolledAt: campusToUtc(dates[0], 0) } },
  );
  const late = await db.users.findOne({ email: 'student09@example.test' }).lean().orFail();
  const student = await db.users.findOne({ email: 'student01@example.test' }).lean().orFail();
  lateId = String(late._id);
  studentId = String(student._id);
  await db.enrollments.updateOne(
    { offeringId, studentId: late._id },
    { $set: { enrolledAt: campusToUtc(dates[1], 0) } },
  );
});
async function createMeeting(date: string, user = 'teacher.ali') {
  return create(await request('attendance/meetings', user, { body: { offeringId, slotId, date } }));
}
async function put(id: string, body: object, user = 'teacher.ali', key = randomUUID()) {
  const req = await request(`attendance/meetings/${id}/entries`, user, { method: 'PUT', body });
  req.headers.set('Idempotency-Key', key);
  return save(req, context(id));
}
it('saves complete sheets atomically, alerts at crossing and clears after correction', async () => {
  const made: z.infer<typeof response>['data'][] = [];
  for (const date of dates) {
    const result = await createMeeting(date);
    expect(result.status).toBe(201);
    made.push(response.parse(await result.json()).data);
  }
  expect(made[0]?.roster.some((r) => r.studentId === lateId)).toBe(false);
  expect(made[1]?.roster.some((r) => r.studentId === lateId)).toBe(true);
  const first = made[0];
  if (!first) throw new Error('Missing first meeting');
  expect((await put(first.id, { version: 1, entries: [] })).status).toBe(422);
  const all = first.roster.map((r) => ({ enrollmentId: r.enrollmentId, status: 'PRESENT' }));
  expect((await put(first.id, { version: 1, entries: all.slice(1) })).status).toBe(422);
  expect((await put(first.id, { version: 1, entries: [...all, all[0]] })).status).toBe(422);
  expect(
    (
      await put(first.id, {
        version: 1,
        entries: [{ enrollmentId: '000000000000000000000001', status: 'ABSENT' }],
      })
    ).status,
  ).toBe(422);
  expect((await put(first.id, { version: 1, entries: all }, 'admin')).status).toBe(403);
  expect((await put(first.id, { version: 1, entries: all }, 'staff.registrar')).status).toBe(403);
  for (const [index, meeting] of made.entries()) {
    const entries = meeting.roster.map((r) => ({
      enrollmentId: r.enrollmentId,
      status: r.studentId === studentId && index >= 3 ? 'ABSENT' : 'PRESENT',
    }));
    const key = randomUUID();
    const body = { version: 1, entries };
    const result = await put(meeting.id, body, 'teacher.ali', key);
    expect(result.status).toBe(200);
    expect((await put(meeting.id, body, 'teacher.ali', key)).status).toBe(200);
    if (index === 0) {
      expect(
        (
          await put(
            meeting.id,
            { ...body, entries: entries.map((entry) => ({ ...entry, status: 'ABSENT' })) },
            'teacher.ali',
            key,
          )
        ).status,
      ).toBe(409);
      expect((await put(meeting.id, body)).status).toBe(412);
    }
    if (index === 3) {
      const result = mine.parse(
        await (await my(await request('attendance/my', 'student01'))).json(),
      );
      expect(result.data.some((r) => r.percentage === '75.00%' && !r.isShortAttendance)).toBe(true);
      expect(await db.outbox.countDocuments({ kind: 'ATTENDANCE_RISK' })).toBe(0);
    }
  }
  const enrollment = await db.enrollments.findOne({ offeringId, studentId }).lean().orFail();
  const risk = mine
    .parse(await (await my(await request('attendance/my', 'student01'))).json())
    .data.find((r) => r.enrollmentId === String(enrollment._id));
  expect(risk).toMatchObject({ percentage: '60.00%', isShortAttendance: true, totalMeetings: 5 });
  expect(
    await db.outbox.countDocuments({ eventKey: `short-attendance:${String(enrollment._id)}:5` }),
  ).toBe(1);
  await db.outbox.updateOne(
    { eventKey: `short-attendance:${String(enrollment._id)}:5` },
    { $set: { state: 'COMPLETED' } },
  );
  const last = made[4];
  if (!last) throw new Error('Missing fifth meeting');
  const corrected = last.roster.map((r) => ({ enrollmentId: r.enrollmentId, status: 'PRESENT' }));
  expect((await put(last.id, { version: 2, entries: corrected })).status).toBe(422);
  expect(
    (await put(last.id, { version: 2, reason: 'Correction', entries: corrected })).status,
  ).toBe(200);
  const recovered = mine
    .parse(await (await my(await request('attendance/my', 'student01'))).json())
    .data.find((r) => r.enrollmentId === String(enrollment._id));
  expect(recovered).toMatchObject({ percentage: '80.00%', isShortAttendance: false });
  expect(await db.audit.countDocuments({ entityId: last.id, reason: 'Correction' })).toBe(1);
  const dropped = last.roster.map((r) => ({
    enrollmentId: r.enrollmentId,
    status: r.studentId === studentId ? 'ABSENT' : 'PRESENT',
  }));
  expect((await put(last.id, { version: 3, reason: 'Recheck', entries: dropped })).status).toBe(
    200,
  );
  expect(
    (await db.outbox.findOne({ eventKey: `short-attendance:${String(enrollment._id)}:5` }).lean())
      ?.state,
  ).toBe('PENDING');
  const late = await db.enrollments.findOne({ offeringId, studentId: lateId }).lean().orFail();
  const lateReport = mine
    .parse(await (await my(await request('attendance/my', 'student09'))).json())
    .data.find((r) => r.enrollmentId === String(late._id));
  expect(lateReport?.totalMeetings).toBe(4);
});
it('rejects attendance access for staff and nonassigned teacher', async () => {
  expect((await sections(await request('attendance/sections', 'staff.registrar'))).status).toBe(
    403,
  );
  expect(
    (
      await report(
        await request(`attendance/sections/${offeringId}/report`, 'staff.registrar'),
        context(offeringId),
      )
    ).status,
  ).toBe(403);
  expect((await createMeeting(dates[0] ?? '', 'teacher.sara')).status).toBe(403);
});
