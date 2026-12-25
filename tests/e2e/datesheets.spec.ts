import { expect, test } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';

test('Admin uploads a DateSheet for students to download and removes it', async ({ page }) => {
  await signIn(page, 'admin', undefined, '/admin/datesheets');
  await expect(page.getByText('Currently No Exam DateSheet Notified!')).toBeVisible();
  await page.getByLabel('Choose file').setInputFiles({
    name: 'exam.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\nexam'),
  });
  await page.getByRole('button', { name: 'Upload DateSheet' }).click();
  await expect(page.getByText('exam.pdf')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
  await signIn(page, 'student01', undefined, '/student/datesheets');
  await expect(page.getByText('exam.pdf')).toBeVisible();
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Download DateSheet' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('exam.pdf');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
  await signIn(page, 'admin', undefined, '/admin/datesheets');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete DateSheet' }).click();
  await expect(page.getByText('Currently No Exam DateSheet Notified!')).toBeVisible();
});
