import { expect, test } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';

test('F06 teacher navigates assigned plans and private published grid responsively', async ({
  page,
}) => {
  await signIn(page, 'teacher.ali', undefined, '/teacher/assessments');
  await expect(page).toHaveURL('/teacher/assessments');
  await page
    .getByRole('combobox', { name: 'Course' })
    .selectOption({ label: 'CS202 · Programming Lab' });
  await page.getByRole('link', { name: /Section A.*Programming Lab/ }).click();
  await expect(page.getByText('PUBLISHED', { exact: true })).toBeVisible();
  const table = page.getByRole('table', { name: 'Draft marks grid' });
  await expect(table).toContainText('Zoya Karim');
  await expect(table).toContainText('90.00');
  await expect(table.getByRole('spinbutton', { name: 'Zoya Karim Quiz' })).toBeDisabled();
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.getByRole('link', { name: '← Back to batches' }).click();
  await page
    .getByRole('combobox', { name: 'Course' })
    .selectOption({ label: 'CS203 · Discrete Mathematics' });
  await page.getByRole('link', { name: /Section A.*Discrete Mathematics/ }).click();
  await expect(page.getByText('Total weight: 100.00%')).toBeVisible();
  await expect(page.getByText('Save a valid plan before entering marks.')).toBeVisible();
  await page.getByRole('button', { name: 'Add item' }).click();
  await expect(page.getByText('Item 5', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save plan' })).toBeDisabled();
});
