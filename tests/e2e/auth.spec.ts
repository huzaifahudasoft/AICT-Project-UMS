import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';

test.use({ trace: 'off' });

function access(login: string) {
  const dir = process.env.ATLAS_BROWSER_DIR;
  if (!dir) throw new Error('Missing isolated browser fixtures.');
  const file = readFileSync(join(dir, '.secrets/test-access.json'), 'utf8');
  const passwords = z.record(z.email(), z.string()).parse(JSON.parse(file));
  return z.string().parse(passwords[`${login}@example.test`]);
}

async function signIn(page: Page, login: string, password = access(login)) {
  await page.goto('/admin/people?role=STAFF');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await page.getByLabel('Email or roll/employee ID').fill(`${login}@example.test`);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

for (const [login, role] of [
  ['admin', 'Admin'],
  ['teacher.ali', 'Teacher'],
  ['student01', 'Student'],
  ['staff.finance', 'Staff'],
] as const) {
  test(`T01: ${role} receives only authorized navigation`, async ({ page }) => {
    await signIn(page, login);
    const people = page.getByRole('link', { name: 'People', exact: true });
    if (role === 'Admin') {
      await expect(page).toHaveURL('/admin/people?role=STAFF');
      await expect(page.getByText('2 people', { exact: true })).toBeVisible();
      await expect(people).toBeVisible();
      await page.getByRole('link', { name: 'Overview', exact: true }).click();
    }
    await expect(page).toHaveURL(`/${role.toLowerCase()}`);
    await expect(page.getByRole('heading', { name: `${role} portal` })).toBeVisible();
    if (role !== 'Admin') {
      await expect(people).toHaveCount(0);
      await page.goto('/admin/people');
      await expect(page).toHaveURL(`/${role.toLowerCase()}`);
    }
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL('/login');
    expect((await page.context().cookies()).some((cookie) => cookie.name === 'ums_session')).toBe(
      false,
    );
  });
}

test('T01: first login is locked and suspension denies the next request', async ({
  page,
  browser,
}) => {
  await signIn(page, 'admin');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('button', { name: 'Create user' }).click();
  const modal = page.getByRole('dialog');
  const id = `test-${randomUUID()}`;
  const name = 'Test Student';
  await modal.getByLabel('Full name').fill(name);
  await modal.getByLabel('Email').fill(`${id}@example.test`);
  await modal.getByLabel('Roll / employee ID').fill(id);
  await modal.getByLabel('Program').selectOption({ label: 'BS Computer Science' });
  await modal.getByLabel('Semester').selectOption('2');
  await modal.getByRole('button', { name: 'Create user' }).click();
  const initial = await modal.locator('code').innerText();
  await modal.getByRole('button', { name: 'Done' }).click();
  const student = await browser.newPage({
    baseURL: new URL(page.url()).origin,
    viewport: { width: 360, height: 800 },
  });
  try {
    await signIn(student, id, initial);
    await expect(student.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
    await student.goto('/student');
    const replacement = `Aa1!${randomUUID()}`;
    await student.getByLabel('Temporary password', { exact: true }).fill(initial);
    await student.getByLabel('New password', { exact: true }).fill(replacement);
    await student.getByLabel('Confirm new password', { exact: true }).fill(replacement);
    await student.getByRole('button', { name: 'Save and continue' }).click();
    await expect(student.getByRole('heading', { name: 'Student portal' })).toBeVisible();
    await page.getByLabel('Search people').fill(id);
    await expect(page.getByText('1 person', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: `Actions for ${name}` }).click();
    const suspend = modal.getByRole('button', { name: 'Suspend user' });
    await suspend.click();
    await expect(modal.getByRole('heading', { name: 'Suspend user' })).toBeVisible();
    await suspend.click();
    await expect(page.getByText(`${name} was suspended.`)).toBeVisible();
    expect((await student.request.get('/api/v1/me')).status()).toBe(401);
    await student.goto('/student');
    await expect(student.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  } finally {
    await student.close();
  }
});
