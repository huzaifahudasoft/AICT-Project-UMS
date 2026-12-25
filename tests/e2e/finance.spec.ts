import { expect, test } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';

test('Student can inspect and print their own partial invoice without horizontal overflow', async ({
  page,
}) => {
  await signIn(page, 'student02', undefined, '/student/finance');
  await expect(page.getByRole('heading', { name: 'Finance' })).toBeVisible();
  await expect(page.getByText('PKR 25,000.00').first()).toBeVisible();
  await expect(page.getByText('Remaining Due', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: /DEMO-STUDENT02/i }).click();
  await expect(page.getByRole('table', { name: 'Installment allocation' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Receipt history' })).toBeVisible();
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByText('Fee Voucher · DEMO-STUDENT02')).toBeVisible();
});

test('Admin issues split invoice, Staff posts offline, Student inspects and Admin reverses', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const signOut = async () => {
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL('/login');
  };
  await signIn(page, 'admin', undefined, '/admin/finance');
  await page.getByRole('button', { name: 'Create Draft Invoice' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Student').selectOption({ label: 'STUDENT12 · Omar Qadir' });
  await dialog.getByLabel('Term').selectOption({ label: 'SPRING-2026' });
  await dialog.getByRole('button', { name: 'Create Draft Invoice' }).click();
  await expect(page.getByText('Finance record saved.')).toBeVisible();
  const invoiceCard = page.locator('article').filter({ hasText: 'STUDENT12 · Omar Qadir' });
  await invoiceCard.getByRole('button', { name: 'Edit Draft' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Installment 1 due date').fill('2026-04-01');
  await dialog.getByLabel('Installment 1 amount PKR').fill('20000');
  await dialog.getByRole('button', { name: 'Add installment' }).click();
  await dialog.getByLabel('Installment 2 due date').fill('2026-05-01');
  await dialog.getByLabel('Installment 2 amount PKR').fill('30000');
  await dialog.getByRole('button', { name: 'Save Draft' }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await invoiceCard.getByRole('button', { name: 'Issue Invoice' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Issue Invoice' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  const card = page.locator('article').filter({ hasText: 'VCH-SPRING-2026-' }).first();
  const voucher = (await card.getByRole('link').textContent())?.trim() ?? '';
  expect(voucher).toMatch(/^VCH-SPRING-2026-/);
  await signOut();
  await signIn(page, 'staff.finance', undefined, '/staff/finance');
  await page.getByRole('link', { name: voucher }).click();
  await expect(page.getByRole('button', { name: /Reverse|Void/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Post Offline Receipt' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reference').fill('E2E-SPLIT-RECEIPT');
  await dialog.getByLabel('Amount PKR').fill('25000');
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  await dialog.getByLabel('Paid on').fill(today);
  await dialog.getByRole('button', { name: 'Post Offline Receipt' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Balance due: PKR 25,000.00')).toBeVisible();
  await signOut();
  await signIn(page, 'student12', undefined, '/student/finance');
  await expect(page.getByText('Remaining Due', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: voucher }).click();
  await expect(
    page.getByRole('table', { name: 'Installment allocation' }).getByText('PAID', { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('table', { name: 'Installment allocation' })
      .getByText('PARTIAL', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Balance due: PKR 25,000.00')).toBeVisible();
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await signOut();
  await signIn(page, 'admin', undefined, '/admin/finance');
  await page.getByRole('link', { name: voucher }).click();
  await page.getByRole('button', { name: 'Reverse Receipt · E2E-SPLIT-RECEIPT' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason').fill('Payment correction');
  await dialog.getByRole('button', { name: 'Reverse Receipt' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Balance due: PKR 50,000.00')).toBeVisible();
  await expect(page.getByText('Reversed', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to finance' }).click();
  await page
    .locator('article')
    .filter({ hasText: voucher })
    .getByRole('button', { name: 'Void Invoice' })
    .click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason').fill('Restore isolated test fixture');
  await dialog.getByRole('button', { name: 'Void Invoice' }).click();
  await expect(dialog).toBeHidden();
  await signOut();
  await signIn(page, 'teacher.ali', undefined, '/teacher/finance');
  await expect(page).toHaveURL('/teacher');
  await page.goto('/teacher/finance');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
});
