import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';
async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
}
async function responsive(page: Page) {
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
}
test('scoped report workspaces, CSV and immutable audit viewer', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, 'admin', undefined, '/admin/reports');
  await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Enrollment report' })).toBeVisible();
  await page.getByLabel('Report kind').selectOption('finance-aging');
  await expect(page.getByRole('table', { name: 'Finance aging report' })).toContainText('PKR');
  await page.getByLabel('Report kind').selectOption('qa-participation');
  await expect(page.getByRole('table', { name: 'QA participation report' })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/student01|ratings/i);
  await page.getByLabel('Report kind').selectOption('enrollment');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('enrollment.csv');
  const file = await download.path();
  if (!file) throw new Error('Missing download');
  expect(await readFile(file, 'utf8')).toContain('courseCode');
  await responsive(page);
  await page.goto('/admin/audit');
  await page.getByLabel('Action', { exact: true }).fill('report.export');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  const entry = page.locator('article').filter({ hasText: 'report.export' }).first();
  await expect(entry).toBeVisible();
  await entry.getByRole('button', { name: 'View details' }).click();
  await expect(page.getByRole('dialog')).toContainText('enrollment');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Create|Edit|Delete/ })).toHaveCount(0);
  await responsive(page);
  await signOut(page);
  await signIn(page, 'staff.registrar', undefined, '/staff/reports');
  await expect(page.getByLabel('Report kind').locator('option')).toHaveText([
    'Enrollment',
    'Cases',
  ]);
  await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
  await responsive(page);
  await page.goto('/staff/audit');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
  await page.goto('/staff');
  await expect(
    page.getByRole('navigation', { name: 'Portal' }).getByRole('link', { name: 'Audit logs' }),
  ).toHaveCount(0);
  await signOut(page);
  await signIn(page, 'teacher.ali', undefined, '/teacher/reports');
  await expect(page.getByLabel('Report kind').locator('option')).toHaveText([
    'Enrollment',
    'Attendance risk',
    'Results distribution',
  ]);
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeVisible();
  await page.getByLabel('Report kind').selectOption('attendance-risk');
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeVisible();
  await page.getByLabel('Report kind').selectOption('results-distribution');
  await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
  await responsive(page);
  await page.goto('/teacher/audit');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
  await page.goto('/teacher');
  await signOut(page);
  await signIn(page, 'student01', undefined, '/student/reports');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
  await page.goto('/student/audit');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
  await page.goto('/student');
  await expect(
    page
      .getByRole('navigation', { name: 'Portal' })
      .getByRole('link', { name: /Reports|Audit logs/ }),
  ).toHaveCount(0);
});
