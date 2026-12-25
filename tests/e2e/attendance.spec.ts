import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';

test.use({ viewport: { width: 1440, height: 900 }, timezoneId: 'America/New_York' });
async function chooseLab(page: Page) {
  await expect(page).toHaveURL(/\/(teacher|admin)\/attendance/);
  if (page.url().includes('/teacher/attendance')) {
    await page
      .getByRole('combobox', { name: 'Course' })
      .selectOption({ label: 'CS202 · Programming Lab' });
    await page.getByRole('link', { name: /Section A.*Programming Lab/ }).click();
    return;
  }
  await page
    .getByRole('combobox', { name: 'Section', exact: true })
    .selectOption({ label: 'CS202 · Programming Lab · A' });
}
async function responsive(page: Page) {
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
}

test('T04: teacher records and corrects a complete sheet, student sees evidence and admin reads reports', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'teacher.ali', undefined, '/teacher/attendance');
  await expect(page).toHaveURL('/teacher/attendance');
  await chooseLab(page);
  await expect(page.getByText('Missing scheduled sheets')).toBeVisible();
  await responsive(page);
  let lastDate = '';
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: 'Select date' }).first().click();
    lastDate = await page.getByLabel('Meeting date').inputValue();
    await page.getByRole('button', { name: 'Start meeting', exact: true }).click();
    const editor = page.getByRole('region', { name: 'Attendance sheet' });
    await expect(editor).toContainText('Unmarked: 1');
    if (i === 0) await responsive(page);
    await editor.getByRole('button', { name: 'Mark all present' }).click();
    if (i >= 3) await editor.getByRole('radio', { name: 'Absent Zoya Karim' }).check();
    await editor.getByRole('button', { name: 'Review and save' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm attendance' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Attendance sheet saved' }),
    ).toBeVisible();
  }
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
  await signIn(page, 'student01', undefined, '/student/attendance');
  const course = page.locator('details[aria-label="CS202 attendance"]');
  await expect(course).toContainText('60.00%');
  await expect(course.getByRole('progressbar')).toHaveAttribute('data-color', 'red');
  await course.locator('summary').click();
  await expect(course.getByRole('table')).toContainText(lastDate);
  await expect(course.getByRole('columnheader')).toHaveText(['Sr. no', 'Date', 'Status']);
  await expect(course).not.toContainText('Fine');
  await responsive(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
  await signIn(page, 'teacher.ali', undefined, '/teacher/attendance');
  await chooseLab(page);
  const row = page
    .getByRole('listitem')
    .filter({ hasText: lastDate })
    .filter({ has: page.getByRole('button', { name: 'Correct sheet' }) });
  await row.getByRole('button', { name: 'Correct sheet' }).click();
  const editor = page.getByRole('region', { name: 'Attendance sheet' });
  await editor.getByRole('radio', { name: 'Present Zoya Karim' }).check();
  await expect(editor.getByRole('button', { name: 'Review and save' })).toBeDisabled();
  await editor.getByLabel('Edit Reason').fill('Corrected after checking register');
  await editor.getByRole('button', { name: 'Review and save' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm attendance' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Attendance sheet saved' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
  await signIn(page, 'student01', undefined, '/student/attendance');
  await expect(course).toContainText('80.00%');
  await expect(course.getByRole('progressbar')).toHaveAttribute('data-color', 'amber');
  await course.locator('summary').click();
  await expect(course.getByRole('table')).toContainText(lastDate);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
  await signIn(page, 'admin', undefined, '/admin/attendance');
  await chooseLab(page);
  await expect(page.getByRole('table', { name: 'Attendance report' })).toContainText('80.00%');
  await expect(
    page
      .getByRole('main')
      .getByRole('button', { name: /Start meeting|Correct sheet|Mark all present/ }),
  ).toHaveCount(0);
  await responsive(page);
  await page.getByLabel('From', { exact: true }).fill(lastDate);
  await page.getByLabel('To', { exact: true }).fill(lastDate);
  await expect(page.getByRole('table', { name: 'Attendance report' })).toContainText('100.00%');
  await page.getByRole('combobox', { name: 'Academic term' }).selectOption({ label: 'FALL-2025' });
  await expect(page).toHaveURL(/\/admin\/attendance\?termId=/);
  await expect(page.getByRole('combobox', { name: 'Section' })).toContainText('CS101');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
  await signIn(page, 'staff.registrar');
  await expect(page).toHaveURL('/staff');
  await expect(
    page.getByRole('navigation', { name: 'Portal' }).getByRole('link', { name: 'Attendance' }),
  ).toHaveCount(0);
  await page.goto('/staff/attendance');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Access denied');
});
