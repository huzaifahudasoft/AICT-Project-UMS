import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';
async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
}
async function selectCourse(page: Page) {
  await expect(page).toHaveURL(/\/(teacher|admin)\/(results|assessments)/);
  if (page.url().includes('/teacher/')) {
    await page
      .getByRole('combobox', { name: 'Course' })
      .selectOption({ label: 'CS201 · Data Structures' });
    await page.getByRole('link', { name: /Section A.*Data Structures/ }).click();
    return;
  }
  await page
    .getByRole('combobox', { name: 'Section' })
    .selectOption({ label: 'CS201 · Data Structures · A' });
}
async function reopen(page: Page, reason: string) {
  await selectCourse(page);
  await page
    .getByRole('table', { name: 'Published results' })
    .getByRole('button', { name: 'Reopen' })
    .first()
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason').fill(reason);
  await dialog.getByRole('button', { name: 'Reopen publication' }).click();
  await expect(
    page.getByText('Publication reopened; the previous result remains official until republished.'),
  ).toBeVisible();
}
async function release(page: Page) {
  await selectCourse(page);
  await expect(page.getByText(/0 missing cells/)).toBeVisible();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Publish results' }).click();
  await expect(page.getByText('Results published.', { exact: true })).toBeVisible();
}
test('T06 teacher publishes, student prints, and Admin reopens without exposing draft marks', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'admin', undefined, '/admin/results');
  await expect(page).toHaveURL('/admin/results');
  await reopen(page, 'Review publication');
  await signOut(page);
  await signIn(page, 'teacher.ali', undefined, '/teacher/results');
  await release(page);
  await signOut(page);
  await signIn(page, 'student01', undefined, '/student/results');
  await expect(page.getByRole('heading', { name: 'Official Transcript' })).toBeVisible();
  await expect(page.getByText('3.36', { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Semester' })).toBeVisible();
  await expect(page.getByRole('row', { name: /CS201.*79.00.*B\+/ })).toBeVisible();
  await page.getByText('CS201 component breakdown').filter({ visible: true }).click();
  await expect(page.getByText('Quiz: 8.00 / 10.00').filter({ visible: true })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('heading', { name: 'Official Transcript' })).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await signOut(page);
  await signIn(page, 'admin', undefined, '/admin/results');
  await reopen(page, 'Correct quiz mark');
  await signOut(page);
  await signIn(page, 'teacher.ali', undefined, '/teacher/assessments');
  await selectCourse(page);
  await page.getByRole('spinbutton', { name: 'Zoya Karim Quiz' }).fill('9');
  await page.getByRole('button', { name: 'Save draft marks' }).click();
  await expect(page.getByText('Draft marks saved.')).toBeVisible();
  await signOut(page);
  await signIn(page, 'student01', undefined, '/student/results');
  await expect(page.getByRole('row', { name: /CS201.*79.00.*B\+/ })).toBeVisible();
  await expect(page.getByText('3.36', { exact: true }).filter({ visible: true })).toBeVisible();
  await signOut(page);
  await signIn(page, 'teacher.ali', undefined, '/teacher/results');
  await release(page);
  await signOut(page);
  await signIn(page, 'student01', undefined, '/student/results');
  await expect(page.getByRole('row', { name: /CS201.*80.00.*A−/ })).toBeVisible();
  await expect(page.getByText('3.51', { exact: true }).filter({ visible: true })).toBeVisible();
  await signOut(page);
  await signIn(page, 'admin', undefined, '/admin/results');
  await reopen(page, 'Restore test fixture');
  await signOut(page);
  await signIn(page, 'teacher.ali', undefined, '/teacher/assessments');
  await selectCourse(page);
  await page.getByRole('spinbutton', { name: 'Zoya Karim Quiz' }).fill('8');
  await page.getByRole('button', { name: 'Save draft marks' }).click();
  await expect(page.getByText('Draft marks saved.')).toBeVisible();
  await signOut(page);
  await signIn(page, 'teacher.ali', undefined, '/teacher/results');
  await release(page);
});
