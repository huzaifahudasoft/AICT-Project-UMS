import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { MongoClient, ObjectId } from 'mongodb';
import { signIn } from '../helpers/browserAuth';

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
}

test('settings, policy revisions and scoped term rollover', async ({ page }) => {
  test.setTimeout(150_000);
  const dir = process.env.ATLAS_BROWSER_DIR;
  if (!dir) throw new Error('Missing browser fixtures');
  const uri = JSON.parse(readFileSync(join(dir, 'mongo-uri.json'), 'utf8')) as string;
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();
  const settings = await db.collection('settings').find({}).toArray();
  const auditIds = await db.collection('audit').distinct('_id');
  const idempotencyIds = await db.collection('idempotency').distinct('_id');
  const voucherCounter = await db
    .collection('counters')
    .findOne({ namespace: 'voucher:SPRING-2026' });
  const active = await db.collection('terms').findOne({ status: 'ACTIVE' });
  const sourceOffering = await db
    .collection('offerings')
    .findOne({ termId: active?._id, status: 'PUBLISHED' });
  const oldInvoice = await db.collection('invoices').findOne({ state: 'ISSUED' });
  if (!active || !sourceOffering || !oldInvoice) throw new Error('Missing seeded fixtures');
  const sourceId = new ObjectId();
  const targetId = new ObjectId();
  const offeringId = new ObjectId();
  const code = `E2E-${sourceId.toHexString().slice(-6).toUpperCase()}`;
  const targetCode = `${code}-NEXT`;
  const createdPolicyIds: ObjectId[] = [];
  let newInvoiceId: ObjectId | undefined;
  try {
    await signIn(page, 'admin', undefined, '/admin/settings');
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    const name = `Campus ${code}`;
    await page.getByLabel('Institution name').fill(name);
    await page.getByLabel('Accent color').fill('#3155AA');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Institution settings saved.')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Institution name')).toHaveValue(name);
    await expect(page.getByLabel('Accent color')).toHaveValue('#3155AA');
    expect((await db.collection('invoices').findOne({ _id: oldInvoice._id }))?.snapshot).toEqual(
      oldInvoice.snapshot,
    );
    await expect(page.getByText(/revisions are locked against editing/)).toBeVisible();
    await expect(page.getByRole('button', { name: /edit revision/i })).toHaveCount(0);
    await page.getByRole('button', { name: 'Create new revision' }).click();
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel('Policy code').fill(code);
    await dialog.getByLabel('Minimum 1', { exact: true }).fill('0');
    await dialog.getByRole('button', { name: 'Save revision' }).click();
    await expect(dialog.getByRole('alert')).toContainText('decreasing');
    await dialog.getByLabel('Minimum 1', { exact: true }).fill('85');
    await dialog.getByRole('button', { name: 'Save revision' }).click();
    await expect(
      page.getByText(`${code} revision 1 saved. Existing terms are unchanged.`),
    ).toBeVisible();
    const createdPolicy = await db.collection('policies').findOne({ code });
    if (!createdPolicy) throw new Error('Missing new revision');
    createdPolicyIds.push(createdPolicy._id);
    await page.goto('/admin/finance');
    await page.getByRole('button', { name: 'Create Draft Invoice' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel('Student').selectOption({ label: 'STUDENT12 · Omar Qadir' });
    await dialog.getByLabel('Term').selectOption({ label: 'SPRING-2026' });
    await dialog.getByRole('button', { name: 'Create Draft Invoice' }).click();
    await expect(dialog).toBeHidden();
    const card = page.locator('article').filter({ hasText: 'STUDENT12 · Omar Qadir' });
    await card.getByRole('button', { name: 'Issue Invoice' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Issue Invoice' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    const student = await db.collection('users').findOne({ email: 'student12@example.test' });
    const newInvoice = await db
      .collection('invoices')
      .findOne({ studentId: student?._id, state: 'ISSUED', live: true });
    if (!newInvoice) throw new Error('Missing issued invoice');
    newInvoiceId = newInvoice._id;
    expect(newInvoice.snapshot).toMatchObject({ institution: name });
    expect((await db.collection('invoices').findOne({ _id: oldInvoice._id }))?.snapshot).toEqual(
      oldInvoice.snapshot,
    );
    await db.collection('terms').updateOne({ _id: active._id }, { $set: { status: 'DRAFT' } });
    await db.collection('terms').insertMany([
      { ...active, _id: sourceId, code, status: 'ACTIVE', version: 1 },
      { ...active, _id: targetId, code: targetCode, status: 'DRAFT', version: 1 },
    ]);
    await db.collection('offerings').insertOne({
      ...sourceOffering,
      _id: offeringId,
      termId: sourceId,
      status: 'DRAFT',
      occupied: 0,
      section: code,
      version: 1,
    });
    await page.goto(`/admin/academics?tab=terms&q=${code}`);
    const row = page.getByRole('row').filter({ hasText: code }).filter({ hasNotText: targetCode });
    await row.getByRole('button').click();
    dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('region', { name: 'Term readiness' })).toContainText(
      'Draft invoices',
    );
    await dialog.getByRole('button', { name: 'Close term' }).click();
    await dialog.getByRole('button', { name: 'Close term' }).click();
    await expect(row).toContainText('Closed');
    await row.getByRole('button').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Rollover term' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel('Target draft term').selectOption(targetId.toHexString());
    await dialog.getByRole('button', { name: 'Rollover term' }).click();
    await expect(page.getByText('Rollover complete: 1 draft offerings cloned.')).toBeVisible();
    expect(
      await db.collection('offerings').countDocuments({ termId: targetId, status: 'DRAFT' }),
    ).toBe(1);
    expect(await db.collection('enrollments').countDocuments({ termId: targetId })).toBe(0);
    await signOut(page);
    for (const role of ['staff.registrar', 'teacher.ali', 'student01']) {
      const portal = role.startsWith('staff')
        ? 'staff'
        : role.startsWith('teacher')
          ? 'teacher'
          : 'student';
      await signIn(page, role, undefined, `/${portal}`);
      await expect(page).toHaveURL(`/${portal}`);
      await expect(page.getByRole('link', { name: /^(Settings|Policies)$/ })).toHaveCount(0);
      await page.goto(`/${portal}/settings`);
      await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
      await page.goto(`/${portal}`);
      await signOut(page);
    }
  } finally {
    await db.collection('terms').deleteMany({ _id: { $in: [sourceId, targetId] } });
    await db.collection('offerings').deleteMany({ termId: { $in: [sourceId, targetId] } });
    await db.collection('terms').updateOne({ _id: active._id }, { $set: { status: 'ACTIVE' } });
    await db.collection('settings').deleteMany({});
    if (settings.length) await db.collection('settings').insertMany(settings);
    await db.collection('policies').deleteMany({ _id: { $in: createdPolicyIds } });
    await db.collection('audit').deleteMany({ _id: { $nin: auditIds } });
    await db.collection('idempotency').deleteMany({ _id: { $nin: idempotencyIds } });
    if (voucherCounter)
      await db
        .collection('counters')
        .replaceOne({ _id: voucherCounter._id }, voucherCounter, { upsert: true });
    else await db.collection('counters').deleteOne({ namespace: 'voucher:SPRING-2026' });
    if (newInvoiceId) {
      await db.collection('invoices').deleteOne({ _id: newInvoiceId });
      await db.collection('outbox').deleteMany({ resourceId: newInvoiceId });
      await db.collection('audit').deleteMany({ entityId: newInvoiceId });
    }
    await client.close();
  }
});
