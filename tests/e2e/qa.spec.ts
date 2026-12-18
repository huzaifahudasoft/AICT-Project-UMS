import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { MongoClient, ObjectId } from 'mongodb';
import { signIn } from '../helpers/browserAuth';

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
}
// The workspace is hidden until its redesign; API coverage remains active.
test.skip('anonymous feedback workspaces, suppression, submission and role isolation', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const dir = process.env.ATLAS_BROWSER_DIR;
  if (!dir) throw new Error('Missing browser fixtures');
  const uri = JSON.parse(readFileSync(join(dir, 'mongo-uri.json'), 'utf8')) as string;
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();
  const source = await db.collection('offerings').findOne({
    courseId: (await db.collection('courses').findOne({ code: 'CS201' }))?._id,
  });
  if (!source) throw new Error('Missing source offering');
  const offeringId = new ObjectId();
  const courseId = new ObjectId();
  const course = await db.collection('courses').findOne({ code: 'CS201' });
  if (!course) throw new Error('Missing course');
  await db.collection('courses').insertOne({ ...course, _id: courseId, code: 'QA-E2E' });
  const student = await db.collection('users').findOne({ email: 'student01@example.test' });
  const enrolled = await db
    .collection('enrollments')
    .findOne({ offeringId: source._id, studentId: student?._id });
  if (!enrolled) throw new Error('Missing enrollment');
  await db
    .collection('offerings')
    .insertOne({ ...source, _id: offeringId, courseId, section: 'QA-E2E' });
  await db
    .collection('enrollments')
    .insertOne({ ...enrolled, _id: new ObjectId(), offeringId, courseId });
  try {
    await signIn(page, 'teacher.ali', undefined, '/teacher/qa');
    await page.getByRole('link', { name: /CS101/ }).click();
    await expect(page.getByText('5 responses')).toBeVisible();
    await expect(page.getByText('Average: 4.20')).toBeVisible();
    await expect(page.getByLabel('Clarity distribution')).toBeVisible();
    await expect(page.getByText(/student01|roll number/i)).toHaveCount(0);
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    const prior = page.url().split('/').at(-1);
    await signOut(page);
    await signIn(page, 'teacher.sara', undefined, `/teacher/qa/${prior ?? ''}`);
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
    await signOut(page);
    await signIn(page, 'admin', undefined, '/admin/qa');
    await page.getByRole('link', { name: /CS101/ }).click();
    await expect(page.getByText('Average: 4.20')).toBeVisible();
    await page.getByRole('link', { name: '← Course feedback' }).click();
    await page.getByRole('button', { name: 'Create QA form' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Offering').selectOption(String(offeringId));
    const local = (offset: number) =>
      new Date(Date.now() + 5 * 3600_000 + offset).toISOString().slice(0, 16);
    await dialog.getByLabel('Opens at (Karachi)').fill(local(-3600_000));
    await dialog.getByLabel('Closes at (Karachi)').fill(local(3600_000));
    await dialog.getByLabel('Minimum responses').fill('4');
    await dialog.getByLabel('Key', { exact: true }).fill('clarity');
    await dialog.getByLabel('Label', { exact: true }).fill('Clarity of teaching');
    await dialog.getByRole('button', { name: 'Save form' }).click();
    expect(
      await dialog
        .getByLabel('Minimum responses')
        .evaluate((el: HTMLInputElement) => el.validity.valid),
    ).toBe(false);
    await dialog.getByLabel('Minimum responses').fill('5');
    await dialog.getByRole('button', { name: 'Save form' }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole('link', { name: /QA-E2E/ }).click();
    await expect(page.getByText('Summary suppressed')).toBeVisible();
    await expect(page.getByText(/Average:/)).toHaveCount(0);
    await signOut(page);
    await signIn(page, 'student01', undefined, '/student/qa');
    await page.getByRole('link', { name: /QA-E2E/ }).click();
    await page.getByRole('radio', { name: '4' }).check();
    await page.getByRole('button', { name: 'Submit feedback' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Submit feedback' }).click();
    await expect(
      page.getByText('Your anonymous feedback has been submitted.', { exact: false }),
    ).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Submitted', { exact: true })).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(0);
    await signOut(page);
    await signIn(page, 'staff.registrar', undefined, '/staff/qa');
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
    await page.goto('/staff');
    await expect(page.getByRole('link', { name: 'Course feedback' })).toHaveCount(0);
  } finally {
    const forms = await db.collection('qaForms').find({ offeringId }).toArray();
    const ids = forms.map((form) => form._id);
    await db.collection('qaAnswers').deleteMany({ formId: { $in: ids } });
    await db.collection('qaParticipation').deleteMany({ formId: { $in: ids } });
    await db.collection('qaForms').deleteMany({ offeringId });
    await db.collection('enrollments').deleteMany({ offeringId });
    await db.collection('offerings').deleteOne({ _id: offeringId });
    await db.collection('courses').deleteOne({ _id: courseId });
    await client.close();
  }
});
