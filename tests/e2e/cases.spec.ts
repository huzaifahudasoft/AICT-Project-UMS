import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';
async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
}
// The workspace is hidden until its redesign; API coverage remains active.
test.skip('student correction, staff public and internal triage, admin approval and role isolation', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'student03', undefined, '/student/cases');
  await page.getByRole('button', { name: 'New Info Correction' }).click();
  const create = page.getByRole('dialog');
  await create.getByLabel('Subject').fill('E2E contact correction');
  await create.getByLabel('Details').fill('Update my contact address');
  await create.getByLabel('Address', { exact: true }).fill('E2E campus address');
  await create.getByRole('button', { name: 'Submit case' }).click();
  await expect(create).toBeHidden();
  const link = page.getByRole('link', { name: /E2E contact correction/ });
  await expect(link).toBeVisible();
  const href = await link.getAttribute('href');
  if (!href) throw new Error('Missing case link');
  const id = href.split('/').at(-1);
  await signOut(page);
  await signIn(page, 'staff.registrar', undefined, '/staff/cases');
  await page.getByRole('link', { name: /E2E contact correction/ }).click();
  await expect(page.getByRole('button', { name: /Approve|Reject/ })).toHaveCount(0);
  await page.getByLabel('Stage').selectOption('REVIEW');
  await page.getByLabel('Assignee').selectOption({ label: 'Nadia Ahmed' });
  await page.getByRole('button', { name: 'Save triage' }).click();
  await expect(page.getByText('Case updated.')).toBeVisible();
  await page.getByLabel('Note visibility').selectOption('INTERNAL');
  await page.getByLabel('Note', { exact: true }).fill('INTERNAL-NOTE-ONLY');
  await page.getByRole('button', { name: 'Add Note' }).click();
  await expect(page.getByText('INTERNAL-NOTE-ONLY')).toBeVisible();
  await page.getByLabel('Note visibility').selectOption('PUBLIC');
  await page.getByLabel('Note', { exact: true }).fill('Public follow-up for student');
  await page.getByRole('button', { name: 'Add Note' }).click();
  await expect(page.getByText('Public follow-up for student')).toBeVisible();
  await signOut(page);
  await signIn(page, 'student03', undefined, href);
  await expect(page.getByText('Public follow-up for student')).toBeVisible();
  await expect(page.getByText('INTERNAL-NOTE-ONLY')).toHaveCount(0);
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await signOut(page);
  await signIn(page, 'admin', undefined, `/admin/cases/${id ?? ''}`);
  await expect(page.getByText('INTERNAL-NOTE-ONLY')).toBeVisible();
  await expect(page.getByText('Public follow-up for student')).toBeVisible();
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve case' }).click();
  await expect(page.getByText('APPROVED', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);
  await signOut(page);
  await signIn(page, 'student03', undefined, '/student/cases');
  await expect(page).toHaveURL('/student/cases');
  const profile = await page.request.get('/api/v1/me');
  expect(await profile.json()).toMatchObject({ data: { address: 'E2E campus address' } });
  await signOut(page);
  await signIn(page, 'staff.finance', undefined, '/staff/cases');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
  await page.goto('/staff');
  await signOut(page);
  await signIn(page, 'teacher.ali', undefined, '/teacher/cases');
  await expect(page).toHaveURL('/teacher');
  await page.goto('/teacher/cases');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
});

test.skip('withdrawal request releases one seat only after Admin approval', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, 'student10', undefined, '/student/enrollment');
  const section = page.getByRole('row').filter({ hasText: 'CS201' });
  await expect(section).toContainText('1 seat left');
  await section.getByRole('button', { name: /Enroll in CS201/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm enrollment' }).click();
  await expect(page.getByRole('region', { name: 'My Enrollments' })).toContainText(
    'Data Structures',
  );
  await page
    .getByRole('region', { name: 'My Enrollments' })
    .getByRole('button', { name: 'Request withdrawal' })
    .click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Details').fill('E2E schedule adjustment');
  await form.getByRole('button', { name: 'Submit request' }).click();
  await expect(page.getByRole('region', { name: 'My Enrollments' })).toContainText(
    'Withdrawal pending',
  );
  await signOut(page);
  await signIn(page, 'admin', undefined, '/admin/cases');
  await page
    .getByRole('link', { name: /Withdrawal/ })
    .first()
    .click();
  await expect(page.getByText('E2E schedule adjustment')).toBeVisible();
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve case' }).click();
  await expect(page.getByText('APPROVED', { exact: true }).first()).toBeVisible();
  await signOut(page);
  await signIn(page, 'student10', undefined, '/student/enrollment');
  await expect(page.getByRole('region', { name: 'My Enrollments' })).toContainText('Withdrawn');
  await expect(page.getByRole('row').filter({ hasText: 'CS201' })).toContainText('1 seat left');
});
