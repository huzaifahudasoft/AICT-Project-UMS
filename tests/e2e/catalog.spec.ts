import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';

test.use({ trace: 'off' });
const code = () => randomUUID().slice(0, 6).toUpperCase();
const dialog = (page: Page) => page.getByRole('dialog');
async function enter(page: Page, tab: string) {
  await signIn(page, 'admin', undefined, `/admin/academics?tab=${tab}`);
  await expect(page.getByRole('heading', { name: 'Academics' })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Academic catalog' }).locator('[aria-current]'),
  ).toHaveText(new RegExp(tab, 'i'));
}
async function widths(page: Page) {
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  }
}

test('T02 / B02: a new department feeds the program form and the new program feeds the student selector', async ({
  page,
}) => {
  await signIn(page, 'admin');
  await page.getByRole('link', { name: 'Academics' }).click();
  const suffix = code();
  const name = `Mathematics ${suffix}`;
  const program = `BS ${name}`;
  const form = dialog(page);
  await page.getByRole('button', { name: 'Create department' }).click();
  await form.getByLabel('Code').fill(`ma-${suffix}`);
  await form.getByLabel('Department name').fill(name);
  await form.getByRole('button', { name: 'Create department' }).click();
  await expect(page.getByRole('table', { name: 'Departments' })).toContainText(`MA-${suffix}`);
  await page.getByRole('link', { name: 'Programs' }).click();
  await page.getByRole('button', { name: 'Create program' }).click();
  const choice = form.getByRole('combobox', { name: 'Department' });
  await choice.selectOption({ label: name });
  await form.getByLabel('Code').fill(`bs-${suffix}`);
  await form.getByLabel('Program name').fill(program);
  await form.getByLabel('Total semesters').fill('6');
  await form.getByRole('button', { name: 'Create program' }).click();
  await expect(page.getByRole('table', { name: 'Programs' })).toContainText(program);
  await page.getByLabel('Filter by department').selectOption({ label: name });
  await expect(page.getByText('1 program', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Actions for BS-${suffix}` }).click();
  await form.getByRole('link', { name: 'Create student account' }).click();
  await expect(form.getByRole('heading', { name: 'Create user' })).toBeVisible();
  await expect(
    form.getByRole('combobox', { name: 'Program' }).locator('option:checked'),
  ).toHaveText(program);
  await expect(form.getByRole('combobox', { name: 'Semester' }).locator('option')).toHaveCount(7);
  await form.getByRole('button', { name: 'Cancel' }).click();
});

test('T02: a referenced course displays counts, reports the server conflict and stays active', async ({
  page,
}) => {
  await enter(page, 'courses');
  const table = page.getByRole('table', { name: 'Courses' });
  await expect(table).toContainText('Data Structures');
  await widths(page);
  await page.getByRole('button', { name: 'Actions for CS201' }).click();
  const modal = dialog(page);
  const archive = modal.getByRole('button', { name: 'Archive course' });
  await archive.click();
  await expect(modal.locator('dd')).toHaveText(['1', '9']);
  await expect(modal).toContainText('Archiving is blocked');
  const response = page.waitForResponse(
    (r) => r.url().includes('/api/v1/courses/') && r.request().method() === 'PATCH',
  );
  await archive.click();
  expect((await response).status()).toBe(409);
  await expect(modal.getByRole('alert')).toContainText('Cannot archive this course');
  await modal.getByRole('button', { name: 'Cancel' }).click();
  await page.reload();
  await expect(table.getByRole('row').filter({ hasText: 'CS201' })).toContainText('Active');
});

test('Admin can filter, edit and archive a new course on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await enter(page, 'courses');
  const key = `SO-${code()}`;
  const form = dialog(page);
  await page.getByRole('button', { name: 'Create course' }).click();
  await form.getByLabel('Code').fill(key);
  await form.getByLabel('Course title').fill('Software Design');
  await form
    .getByRole('combobox', { name: 'Department' })
    .selectOption({ label: 'Computer Science' });
  await form.getByLabel('Credit hours').fill('3');
  await form.getByRole('button', { name: 'Create course' }).click();
  await expect(form).toHaveCount(0);
  await page.getByLabel('Search courses').fill(key);
  await expect(page.getByText('1 course', { exact: true })).toBeVisible();
  const details = page.getByRole('button', { name: `Details for ${key}` });
  await details.click();
  await form.getByRole('button', { name: 'Edit course' }).click();
  await form.getByLabel('Credit hours').fill('4');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(details).toContainText('4 credits');
  await details.click();
  const archive = form.getByRole('button', { name: 'Archive course' });
  await archive.click();
  await expect(form.locator('dd')).toHaveText(['0', '0']);
  await archive.click();
  await expect(details).toContainText('Archived');
  await page.getByLabel('Filter by status').selectOption('ARCHIVED');
  await page.reload();
  await expect(details).toContainText('Archived');
});

test('room building and capacity filters track versioned saves', async ({ page }) => {
  await enter(page, 'rooms');
  const key = `L-${code()}`;
  const form = dialog(page);
  await page.getByRole('button', { name: 'Create room' }).click();
  await form.getByLabel('Code').fill(key);
  await form.getByLabel('Building').fill('North Wing');
  await form.getByLabel('Capacity').fill('40');
  await form.getByRole('button', { name: 'Create room' }).click();
  await expect(form).toHaveCount(0);
  await page.getByLabel('Filter by building').fill('North');
  await page.getByLabel('Minimum capacity').fill('39');
  await expect(page.getByText('1 room', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Actions for ${key}` }).click();
  await form.getByLabel('Capacity').fill('38');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'No rooms found' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove At least 39 seats' }).click();
  await expect(page.getByRole('table', { name: 'Rooms' })).toContainText('38 seats');
});

test('institution changes persist and a new policy revision leaves the current grade scale intact', async ({
  page,
}) => {
  await signIn(page, 'admin');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Grade scale' })).toContainText('3.70');
  await widths(page);
  const institution = `Campus ${code()}`;
  await page.getByLabel('Institution name').fill(institution);
  await page.getByLabel('Service categories').fill('Records\nAdvising');
  await page.getByLabel('Email').fill('office@example.test');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Institution settings saved.')).toBeVisible();
  await expect(page.getByRole('banner')).toContainText(institution);
  await page.reload();
  await expect(page.getByLabel('Institution name')).toHaveValue(institution);
  await expect(page.getByLabel('Email')).toHaveValue('office@example.test');
  await expect(page.getByLabel('Service categories')).toHaveValue('Records\nAdvising');
  await page.getByRole('button', { name: 'Create new revision' }).click();
  const form = dialog(page);
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await form.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
  await form.getByLabel('Attendance threshold').fill('77.5');
  await form.getByLabel('Minimum 1', { exact: true }).fill('79');
  await form.getByRole('button', { name: 'Save revision' }).click();
  await expect(form.getByRole('alert')).toContainText('decreasing');
  await form.getByLabel('Minimum 1', { exact: true }).fill('86');
  await form.getByRole('button', { name: 'Save revision' }).click();
  await expect(page.getByText(/revision 2 saved/)).toBeVisible();
  await expect(page.getByText('77.5%', { exact: true })).toBeVisible();
  await page.getByLabel('Policy revision').selectOption({ label: 'DEFAULT-2026 · Revision 1' });
  await expect(page.getByText('Active term', { exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Grade scale' })).toContainText('85%');
});

test('a Student cannot reach Admin catalog or settings through deep links', async ({ page }) => {
  await signIn(page, 'student11', undefined, '/admin/academics');
  await expect(page).toHaveURL('/student');
  await page.goto('/admin/settings');
  await expect(page).toHaveURL('/student');
  await expect(page.getByRole('link', { name: /Settings|Academics/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Circuit Analysis/ })).toBeVisible();
});
