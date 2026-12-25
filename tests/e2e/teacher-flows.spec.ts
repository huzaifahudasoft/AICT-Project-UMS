import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
}
async function batch(page: Page, area: string, code: string, title: string) {
  await page.goto(`/teacher/${area}`);
  await page
    .getByRole('combobox', { name: 'Course', exact: true })
    .selectOption({ label: `${code} · ${title}` });
  const card = page.getByRole('link', { name: new RegExp(`Section A.*${title}`) });
  await expect(card).toContainText(/Room/);
  await expect(card).toContainText(/Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/);
  await expect(card).toContainText(/\d{2}:\d{2}/);
  await card.click();
  await expect(page).toHaveURL(new RegExp(`/teacher/${area}/[a-f0-9]{24}`));
  await expect(page.getByRole('heading', { name: `${title} · Section A` })).toBeVisible();
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
}
test('Teacher classes and course to batch flows, draft blanks and missing marks warning', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'admin', undefined, '/admin/results');
  await page
    .getByRole('combobox', { name: 'Section' })
    .selectOption({ label: 'CS201 · Data Structures · A' });
  await page
    .getByRole('table', { name: 'Published results' })
    .getByRole('button', { name: 'Reopen' })
    .first()
    .click();
  await page.getByLabel('Reason').fill('Teacher workflow test');
  await page.getByRole('dialog').getByRole('button', { name: 'Reopen publication' }).click();
  await expect(
    page.getByText('Publication reopened; the previous result remains official until republished.'),
  ).toBeVisible();
  await signOut(page);
  await signIn(page, 'teacher.ali', undefined, '/teacher/calendar');
  await expect(page.getByRole('heading', { name: 'Classes' })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('Asia/Karachi');
  await page.getByRole('button', { name: 'Agenda List' }).click();
  const lesson = page.getByRole('region', { name: 'Agenda List' }).getByRole('article').first();
  await expect(lesson).toContainText('Section');
  await expect(lesson).toContainText('Class');
  await expect(lesson).not.toContainText('PUBLISHED');
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.goto('/teacher/today-classes');
  await expect(page).toHaveURL('/teacher/calendar');
  await page.goto('/teacher/my-sections');
  await expect(page).toHaveURL('/teacher/calendar');
  await batch(page, 'attendance', 'CS202', 'Programming Lab');
  await expect(page.getByText('Meeting history')).toBeVisible();
  await batch(page, 'assessments', 'CS202', 'Programming Lab');
  await expect(page.getByRole('heading', { name: 'Assessment plan' })).toBeVisible();
  await batch(page, 'results', 'CS201', 'Data Structures');
  const quiz = page.getByRole('spinbutton', { name: 'Zoya Karim Quiz' });
  const secondQuiz = page.getByRole('spinbutton', { name: 'Ibrahim Aziz Quiz' });
  await quiz.fill('');
  await secondQuiz.fill('');
  await page.getByRole('button', { name: 'Save Draft' }).click();
  await expect(page.getByText('Draft marks saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Missing marks' });
  await expect(warning).toContainText('2 students have missing marks');
  await expect(warning).toContainText('Zoya Karim');
  await expect(warning).toContainText('STUDENT01');
  await expect(warning).toContainText('Ibrahim Aziz');
  await expect(warning).toContainText('STUDENT02');
  await expect(warning).toContainText('must be completed');
  await warning.getByRole('button', { name: 'Go Back & Enter Marks' }).click();
  await quiz.fill('8');
  await secondQuiz.fill('7');
  await page.getByRole('button', { name: 'Save Draft' }).click();
  await expect(page.getByRole('button', { name: 'Save Draft' })).toBeDisabled();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Publish results' }).click();
  await expect(page.getByText('Results published.')).toBeVisible();
});
