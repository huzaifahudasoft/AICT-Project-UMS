import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test, type Page } from '@playwright/test';
import { MongoClient, ObjectId } from 'mongodb';
import { signIn } from '../helpers/browserAuth';
async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
}
test('announcements and live inbox across roles', async ({ page }) => {
  test.setTimeout(150_000);
  const dir = process.env.ATLAS_BROWSER_DIR;
  if (!dir) throw new Error('Missing browser fixtures');
  const uri = JSON.parse(readFileSync(join(dir, 'mongo-uri.json'), 'utf8')) as string;
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();
  const course = await db.collection('courses').findOne({ code: 'CS201' });
  const source = await db.collection('offerings').findOne({ courseId: course?._id });
  const student = await db.collection('users').findOne({ email: 'student01@example.test' });
  if (!course || !source || !student) throw new Error('Missing fixture records');
  const enrollment = await db
    .collection('enrollments')
    .findOne({ offeringId: source._id, studentId: student._id });
  if (!enrollment) throw new Error('Missing student enrollment');
  const courseId = new ObjectId();
  const offeringId = new ObjectId();
  await db.collection('courses').insertOne({ ...course, _id: courseId, code: 'COMMS-E2E' });
  await db
    .collection('offerings')
    .insertOne({ ...source, _id: offeringId, courseId, section: 'COMMS-E2E' });
  await db
    .collection('enrollments')
    .insertOne({ ...enrollment, _id: new ObjectId(), courseId, offeringId });
  const title = `E2E campus bulletin ${String(offeringId)}`;
  const sectionTitle = `E2E section bulletin ${String(offeringId)}`;
  try {
    await signIn(page, 'admin', undefined, '/admin/announcements');
    await page.getByRole('button', { name: 'Create announcement' }).click();
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel('Title').fill(title);
    await dialog.getByLabel('Message').fill('Campus update for everyone');
    await dialog.getByRole('button', { name: 'Save draft' }).click();
    await expect(dialog).toBeHidden();
    let article = page.locator('article').filter({ hasText: title });
    await article.getByRole('button', { name: 'Publish', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Publish announcement' }).click();
    await expect(article.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0);
    await expect(article.getByRole('button', { name: 'Archive' })).toBeVisible();
    await signOut(page);
    await signIn(page, 'teacher.ali', undefined, '/teacher/announcements');
    await page.getByRole('button', { name: 'Create announcement' }).click();
    dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Audience').locator('option')).toHaveText(['OFFERING']);
    await dialog.getByLabel('Title').fill(sectionTitle);
    await dialog.getByLabel('Message').fill('Section update');
    await dialog.getByLabel('Target').selectOption(String(offeringId));
    await dialog.getByRole('button', { name: 'Save draft' }).click();
    await expect(dialog).toBeHidden();
    article = page.locator('article').filter({ hasText: sectionTitle });
    await article.getByRole('button', { name: 'Publish', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Publish announcement' }).click();
    await expect(article.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0);
    await expect(article.getByRole('button', { name: 'Archive' })).toBeVisible();
    const records = await db
      .collection('announcements')
      .find({ title: { $in: [title, sectionTitle] } })
      .toArray();
    expect(records).toHaveLength(2);
    const keys = records.map((r) => `announcement-published:${String(r._id)}`);
    const other = await db
      .collection('outbox')
      .find({ state: 'PENDING', eventKey: { $nin: keys } })
      .toArray();
    try {
      await db
        .collection('outbox')
        .updateMany(
          { _id: { $in: other.map((r) => r._id) } },
          { $set: { nextRunAt: new Date(Date.now() + 3600_000) } },
        );
      await promisify(execFile)('npm', ['run', 'worker:start', '--', '--once'], {
        timeout: 30_000,
        env: {
          ...process.env,
          APP_ENV: 'test',
          DEMO_MODE: 'true',
          MONGODB_URI: uri,
          APP_ORIGIN: 'http://127.0.0.1:3100',
          SESSION_SECRET: 'fixture-secret-with-at-least-32-characters',
        },
      });
    } finally {
      for (const event of other)
        await db
          .collection('outbox')
          .updateOne({ _id: event._id }, { $set: { nextRunAt: event.nextRunAt as Date } });
    }
    await signOut(page);
    await signIn(page, 'student01', undefined, '/student/announcements');
    await expect(page.getByText(title)).toBeVisible();
    await expect(page.getByText(sectionTitle)).toBeVisible();
    const studentCard = page.locator('article').filter({ hasText: title });
    await expect(studentCard).toContainText('Campus update for everyone');
    await expect(studentCard).not.toContainText(/PUBLISHED|Expires|Karachi/);
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    const bell = page.getByRole('button', { name: /Notifications, \d+ unread/ });
    const before = Number((await bell.getAttribute('aria-label'))?.match(/\d+/)?.[0]);
    expect(before).toBeGreaterThanOrEqual(2);
    await bell.click();
    await page.getByRole('link', { name: 'View all notifications' }).click();
    const item = page.locator('article').filter({ hasText: 'New announcement' }).first();
    await item.getByRole('button', { name: 'Mark read' }).click();
    await expect(
      page.getByRole('button', { name: `Notifications, ${String(before - 1)} unread` }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole('button', { name: `Notifications, ${String(before - 1)} unread` }),
    ).toBeVisible();
    await signOut(page);
    await signIn(page, 'student12', undefined, '/student/announcements');
    await expect(page.getByText(title)).toBeVisible();
    await expect(page.getByText(sectionTitle)).toHaveCount(0);
    await signOut(page);
    await signIn(page, 'staff.registrar', undefined, '/staff/announcements');
    await expect(page.getByText(title)).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Create announcement|Edit draft|Publish|Archive/ }),
    ).toHaveCount(0);
  } finally {
    const records = await db
      .collection('announcements')
      .find({ title: { $in: [title, sectionTitle] } })
      .toArray();
    const keys = records.map((r) => `announcement-published:${String(r._id)}`);
    await db.collection('notifications').deleteMany({ eventKey: { $in: keys } });
    await db.collection('outbox').deleteMany({ eventKey: { $in: keys } });
    await db.collection('announcements').deleteMany({ _id: { $in: records.map((r) => r._id) } });
    await db.collection('enrollments').deleteMany({ offeringId });
    await db.collection('offerings').deleteOne({ _id: offeringId });
    await db.collection('courses').deleteOne({ _id: courseId });
    await client.close();
  }
});
