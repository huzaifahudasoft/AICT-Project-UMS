import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';

test.use({ trace: 'off' });
const registry = '/staff/registry';
const privateFields = /email|phone|address|@example|attendance|marks|fees|invoices|balance|grades/i;
const form = (page: Page) => page.getByRole('dialog');
async function edit(page: Page) {
  await page.getByRole('button', { name: 'Actions for Farah Khan' }).click();
  await form(page).getByRole('button', { name: 'Manage Grants' }).click();
  await expect(form(page).getByRole('checkbox')).toHaveCount(6);
}

test('Admin previews departmental routes and requires an audit reason; grants and revocations end old Staff sessions', async ({
  page,
  browser,
}) => {
  test.slow();
  await signIn(page, 'admin', undefined, '/admin/people?role=STAFF');
  const staff = await browser.newPage({ baseURL: new URL(page.url()).origin });
  let requests = 0;
  staff.on('request', (r) => {
    if (r.url().includes('/api/v1/registry/students')) requests++;
  });
  try {
    await signIn(staff, 'staff.finance', undefined, registry);
    await expect(staff.getByRole('heading', { name: 'Access denied' })).toBeVisible();
    await expect(staff.getByRole('searchbox')).toHaveCount(0);
    await expect(staff.locator('body')).not.toContainText(/STUDENT01|STUDENT11/i);
    expect(requests).toBe(0);
    await edit(page);
    const dialog = form(page);
    await expect(dialog).toContainText('Department: Electrical Engineering');
    await expect(dialog.getByRole('combobox')).toHaveCount(0);
    const preview = dialog.getByRole('region', { name: 'Portal tool preview' });
    const check = dialog.getByRole('checkbox', { name: 'registry.read' });
    const submit = dialog.getByRole('button', { name: 'Save grants' });
    await expect(preview).toContainText('Receipt posting');
    await expect(preview).not.toContainText('Student registry');
    await check.check();
    await expect(preview).toContainText('Student registry');
    await expect(preview).toContainText('/staff/registry');
    await submit.click();
    await expect(dialog.getByRole('alert')).toContainText('Enter an audit reason');
    await dialog.getByLabel('Audit Reason').fill('Cover the registry shift');
    await submit.click();
    await expect(
      page.getByText('Farah Khan: grants saved. 0 cases returned to the Admin queue.'),
    ).toBeVisible();
    expect((await staff.request.get('/api/v1/me')).status()).toBe(401);
    await signIn(staff, 'staff.finance', undefined, registry);
    const list = staff.getByRole('table', { name: 'Students' });
    await expect(list).toContainText('Lina Hamid');
    await expect(list).not.toContainText('Zoya Karim');
    await page.reload();
    await edit(page);
    await expect(check).toBeChecked();
    await check.uncheck();
    await expect(preview).not.toContainText('/staff/registry');
    await dialog.getByLabel('Audit Reason').fill('Registry cover ended');
    await submit.click();
    await expect(dialog).toHaveCount(0);
    expect((await staff.request.get('/api/v1/registry/students')).status()).toBe(401);
    await staff.reload();
    await expect(staff.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  } finally {
    await staff.close();
  }
});

test('registry.read searches names and rolls without contacts, academic outcomes or finance data', async ({
  page,
}) => {
  await signIn(page, 'staff.registrar');
  const nav = page.getByRole('navigation', { name: 'Portal' });
  await nav.getByRole('link', { name: 'Student registry' }).click();
  await expect(page).toHaveURL(registry);
  const main = page.getByRole('main');
  const table = main.getByRole('table', { name: 'Students' });
  await expect(table).toContainText('Zoya Karim');
  await expect(table).not.toContainText(privateFields);
  await expect(main.getByRole('option', { name: 'BSEE' })).toHaveCount(0);
  await page.getByLabel('Filter by program').selectOption({ label: 'BSCS' });
  await page.getByLabel('Filter by semester').selectOption('2');
  await expect(page).toHaveURL(/programId=\w+&semesterNo=2/);
  const search = main.getByRole('searchbox');
  await search.fill('Lina Hamid');
  await expect(main.getByRole('heading', { name: 'No students found' })).toBeVisible();
  const response = page.waitForResponse(
    (r) => r.url().includes('/registry/students?') && r.url().includes('q=student01'),
  );
  await search.fill('student01');
  expect(await (await response).text()).not.toMatch(privateFields);
  await expect(main.getByText('1 student', { exact: true })).toBeVisible();
  await expect(page).not.toHaveURL(/student01/i);
  await table.getByRole('button', { name: 'Zoya Karim', exact: true }).click();
  const details = form(page);
  for (const label of [
    'BSCS',
    'SPRING-2026',
    'CS201 · Data Structures',
    'CS202 · Programming Lab',
    'Section A · 3 credits',
  ])
    await expect(details).toContainText(label);
  await expect(details).not.toContainText(privateFields);
  await expect(details).not.toContainText('CS101');
  await page.keyboard.press('Escape');
  const byName = page.waitForResponse(
    (r) => r.url().includes('/registry/students?') && r.url().includes('q=zoya'),
  );
  await search.fill('zoya');
  expect((await byName).status()).toBe(200);
  await expect(table).toContainText('STUDENT01');
  await page.reload();
  await expect(search).toHaveValue('');
  await expect(page.getByLabel('Filter by semester')).toHaveValue('2');
});

test('registry filters, pages and opens the same read-only sections on mobile', async ({
  page,
}) => {
  await signIn(page, 'staff.registrar', undefined, registry);
  await expect(page.getByRole('table', { name: 'Students' })).toContainText('BSCS');
  for (const width of [1440, 1024, 768, 360]) {
    await page.setViewportSize({ width, height: 800 });
    if (width >= 768) {
      const badge = page
        .getByRole('table', { name: 'Students' })
        .getByText('Active', { exact: true })
        .first();
      expect(await badge.evaluate((node) => node.clientHeight)).toBeLessThan(32);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  }
  await page.getByLabel('Rows per page').selectOption('10');
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Page 2 of 2')).toBeVisible();
  await page.getByRole('searchbox').fill('student01');
  await expect(page.getByText('1 student', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Details for Zoya Karim' }).click();
  await expect(form(page)).toContainText('CS201');
  await expect(form(page)).not.toContainText(privateFields);
  expect(await form(page).evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByLabel('Rows per page')).toHaveValue('25');
});
