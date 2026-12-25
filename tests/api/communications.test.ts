import { expect, it, vi } from 'vitest';
import { models as db } from '@/lib/db/modelRegistry';
import { runOutboxBatch } from '@/workers/batch';
import { demoApi } from '../helpers/demoApi';

const request = demoApi('communications-worker');
it('claims jobs concurrently, delivers idempotently and retries unknown kinds with a lease', async () => {
  const user = await db.users.findOne({ email: 'student01@example.test' }).orFail();
  const resourceId = user._id;
  const now = new Date();
  await db.outbox.deleteMany({});
  await db.notifications.deleteMany({ eventKey: /^worker-test:/ });
  for (const kind of [
    'SCHEDULE_RELEASE',
    'ENROLLMENT_CONFIRMED',
    'ATTENDANCE_RISK',
    'RESULTS_PUBLISHED',
    'INVOICE_ISSUED',
    'RECEIPT_POSTED',
    'RECEIPT_REVERSED',
    'CASE_UPDATED',
    'CASE_DECIDED',
    'WITHDRAWAL_APPROVED',
    'ANNOUNCEMENT_PUBLISHED',
  ]) {
    await new db.outbox({
      eventKey: `worker-test:${kind}`,
      kind,
      resourceId,
      recipientIds: [user._id],
      state: 'PENDING',
      attempts: 0,
      nextRunAt: now,
    }).save();
  }
  const results = await Promise.all([
    runOutboxBatch({ now, workerId: 'a' }),
    runOutboxBatch({ now, workerId: 'b' }),
  ]);
  expect(results.reduce((sum, result) => sum + result.completed, 0)).toBe(11);
  expect(
    await db.notifications.countDocuments({ userId: user._id, eventKey: /^worker-test:/ }),
  ).toBe(11);
  await db.outbox.updateMany(
    { eventKey: /^worker-test:/ },
    { $set: { state: 'PENDING', nextRunAt: now } },
  );
  await runOutboxBatch({ now });
  expect(
    await db.notifications.countDocuments({ userId: user._id, eventKey: /^worker-test:/ }),
  ).toBe(11);
  await new db.outbox({
    eventKey: 'worker-test:unknown',
    kind: 'UNKNOWN',
    resourceId,
    recipientIds: [user._id],
    state: 'PENDING',
    attempts: 0,
    nextRunAt: now,
  }).save();
  await runOutboxBatch({ now });
  const failed = await db.outbox.findOne({ eventKey: 'worker-test:unknown' }).orFail();
  expect(failed.state).toBe('PENDING');
  expect(failed.lastErrorCode).toBe('UNSUPPORTED_KIND');
  expect(failed.nextRunAt.getTime()).toBe(now.getTime() + 1000);
  await db.outbox.updateOne(
    { _id: failed._id },
    { $set: { state: 'PROCESSING', leaseUntil: new Date(now.getTime() + 30_000) } },
  );
  expect(await runOutboxBatch({ now })).toEqual({ completed: 0, failed: 0 });
  await db.outbox.updateOne({ _id: failed._id }, { $set: { attempts: 5, leaseUntil: now } });
  await runOutboxBatch({ now });
  expect((await db.outbox.findById(failed._id).orFail()).state).toBe('DEAD');
});

it('retries a transient delivery failure without blocking other events', async () => {
  const user = await db.users.findOne({ email: 'student01@example.test' }).orFail();
  const now = new Date();
  for (const suffix of ['a', 'b'])
    await new db.outbox({
      eventKey: `transient:${suffix}`,
      kind: 'RESULTS_PUBLISHED',
      resourceId: user._id,
      recipientIds: [user._id],
      state: 'PENDING',
      attempts: 0,
      nextRunAt: now,
    }).save();
  const spy = vi.spyOn(db.notifications, 'updateOne').mockImplementationOnce(() => {
    throw new Error('private sensitive failure');
  });
  expect(await runOutboxBatch({ now })).toEqual({ completed: 1, failed: 1 });
  spy.mockRestore();
  const pending = await db.outbox.findOne({ eventKey: /^transient:/, state: 'PENDING' }).orFail();
  expect(pending.lastErrorCode).toBe('DELIVERY_FAILED');
  expect(pending.nextRunAt.getTime()).toBe(now.getTime() + 1000);
  expect(await runOutboxBatch({ now: new Date(now.getTime() + 1000) })).toEqual({
    completed: 1,
    failed: 0,
  });
  const rows = await db.notifications.find({ eventKey: /^transient:/ }).lean();
  expect(rows).toHaveLength(2);
  expect(JSON.stringify(rows)).not.toMatch(/private|sensitive|grade|score|internal/i);
});

it('enforces announcement targeting, lifecycle, notification ownership and idempotent reads', async () => {
  const { GET: list, POST: create } = await import('@/app/api/v1/announcements/route');
  const { GET: detail, PATCH: edit } = await import('@/app/api/v1/announcements/[id]/route');
  const { POST: publish } = await import('@/app/api/v1/announcements/[id]/publish/route');
  const { POST: archive } = await import('@/app/api/v1/announcements/[id]/archive/route');
  const { GET: inbox } = await import('@/app/api/v1/notifications/route');
  const { POST: read } = await import('@/app/api/v1/notifications/[id]/read/route');
  const { POST: readAll } = await import('@/app/api/v1/notifications/read-all/route');
  const { z } = await import('zod');
  const data = z.object({ data: z.object({ id: z.string(), version: z.number() }) });
  const inboxData = z.object({
    data: z.object({
      data: z.array(z.object({ id: z.string(), title: z.string() })),
      unreadCount: z.number(),
    }),
  });
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
  const source = await db.courses.findOne({ code: 'CS201' }).orFail();
  const offering = await db.offerings.findOne({ courseId: source._id }).orFail();
  const own = {
    title: 'Section notice',
    body: 'Section message',
    audience: 'OFFERING',
    targetId: String(offering._id),
  };
  const global = { title: 'Campus notice', body: 'Campus message', audience: 'ALL' };
  expect(
    (await create(await request('announcements', 'teacher.ali', { body: global }))).status,
  ).toBe(403);
  expect((await create(await request('announcements', 'teacher.sara', { body: own }))).status).toBe(
    403,
  );
  expect(
    (await create(await request('announcements', 'staff.registrar', { body: global }))).status,
  ).toBe(403);
  expect(
    (await create(await request('announcements', 'admin', { body: { ...global, unknown: true } })))
      .status,
  ).toBe(422);
  expect(
    (
      await create(
        await request('announcements', 'admin', {
          body: { ...global, targetId: String(offering._id) },
        }),
      )
    ).status,
  ).toBe(422);
  expect(
    (
      await create(
        await request('announcements', 'admin', {
          body: { ...global, expiresAt: new Date(Date.now() - 60_000).toISOString() },
        }),
      )
    ).status,
  ).toBe(422);
  const adminCreated = await create(await request('announcements', 'admin', { body: global }));
  expect(adminCreated.status).toBe(201);
  const adminForm = data.parse(await adminCreated.json()).data;
  expect(
    (await detail(await request(`announcements/${adminForm.id}`, 'student01'), ctx(adminForm.id)))
      .status,
  ).toBe(404);
  expect(
    (
      await edit(
        await request(`announcements/${adminForm.id}`, 'admin', {
          method: 'PATCH',
          version: adminForm.version,
          body: { title: 'Campus notice updated' },
        }),
        ctx(adminForm.id),
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await publish(
        await request(`announcements/${adminForm.id}/publish`, 'admin', { body: {} }),
        ctx(adminForm.id),
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await publish(
        await request(`announcements/${adminForm.id}/publish`, 'admin', { body: {} }),
        ctx(adminForm.id),
      )
    ).status,
  ).toBe(409);
  const teacherCreated = await create(await request('announcements', 'teacher.ali', { body: own }));
  expect(teacherCreated.status).toBe(201);
  const teacherForm = data.parse(await teacherCreated.json()).data;
  expect(
    (
      await publish(
        await request(`announcements/${teacherForm.id}/publish`, 'teacher.ali', { body: {} }),
        ctx(teacherForm.id),
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await detail(
        await request(`announcements/${teacherForm.id}`, 'student01'),
        ctx(teacherForm.id),
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await detail(
        await request(`announcements/${teacherForm.id}`, 'student12'),
        ctx(teacherForm.id),
      )
    ).status,
  ).toBe(404);
  const studentList = await list(await request('announcements', 'student01'));
  expect(JSON.stringify(await studentList.json())).toContain('Campus notice updated');
  await runOutboxBatch();
  const before = inboxData.parse(
    await (await inbox(await request('notifications', 'student01'))).json(),
  ).data;
  const announcementNotification = before.data.find((entry) => entry.title === 'New announcement');
  expect(announcementNotification).toBeDefined();
  const notificationId = announcementNotification?.id ?? '';
  expect(
    (
      await read(
        await request(`notifications/${notificationId}/read`, 'student02', { body: {} }),
        ctx(notificationId),
      )
    ).status,
  ).toBe(404);
  const first = await read(
    await request(`notifications/${notificationId}/read`, 'student01', { body: {} }),
    ctx(notificationId),
  );
  const firstBody = z.object({ data: z.object({ readAt: z.string() }) }).parse(await first.json());
  const second = await read(
    await request(`notifications/${notificationId}/read`, 'student01', { body: {} }),
    ctx(notificationId),
  );
  expect(
    z.object({ data: z.object({ readAt: z.string() }) }).parse(await second.json()).data.readAt,
  ).toBe(firstBody.data.readAt);
  const after = inboxData.parse(
    await (await inbox(await request('notifications', 'student01'))).json(),
  ).data;
  expect(after.unreadCount).toBe(before.unreadCount - 1);
  expect(
    (await readAll(await request('notifications/read-all', 'student01', { body: {} }))).status,
  ).toBe(200);
  expect(
    inboxData.parse(
      await (await inbox(await request('notifications?unreadOnly=true', 'student01'))).json(),
    ).data.unreadCount,
  ).toBe(0);
  expect(
    (
      await archive(
        await request(`announcements/${teacherForm.id}/archive`, 'teacher.ali', { body: {} }),
        ctx(teacherForm.id),
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await detail(
        await request(`announcements/${teacherForm.id}`, 'student01'),
        ctx(teacherForm.id),
      )
    ).status,
  ).toBe(404);
  await db.announcements.updateOne(
    { _id: adminForm.id },
    { $set: { expiresAt: new Date(Date.now() - 1000) } },
  );
  expect(
    (await detail(await request(`announcements/${adminForm.id}`, 'student01'), ctx(adminForm.id)))
      .status,
  ).toBe(404);
}, 30000);

it('worker CLI exits successfully in once mode', async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const { stdout } = await promisify(execFile)('npm', ['run', 'worker:start', '--', '--once'], {
    env: process.env,
    timeout: 30_000,
  });
  expect(stdout).toContain('outbox.heartbeat');
}, 40_000);
