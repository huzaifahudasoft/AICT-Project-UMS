import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';

const sizes = [
  { width: 320, height: 568 },
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];
async function fits(page: Page) {
  for (const size of sizes) {
    await page.setViewportSize(size);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBeLessThanOrEqual(0);
  }
}
test('login and student navigation, drawer, notifications and profile fit phones', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto('/login');
  await fits(page);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page
      .getByLabel('Email or roll/employee ID')
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(16);
  await signIn(page, 'student02');
  await expect(page).toHaveURL('/student');
  const card = page.getByRole('region', { name: 'Student profile summary' });
  await expect(card.getByRole('link', { name: /edit profile/i })).toHaveCount(0);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  const drawer = page.getByRole('dialog', { name: 'Menu' });
  await expect(drawer.getByRole('link', { name: 'Overview' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await drawer.getByRole('link', { name: 'My profile' }).click();
  await expect(page).toHaveURL('/student/profile');
  await expect(page.getByLabel('Upload picture')).toBeVisible();
  await expect(drawer).toBeHidden();
  await page.getByRole('button', { name: /Notifications, \d+ unread/ }).click();
  const notice = page.getByRole('dialog', { name: 'Unread notifications' });
  const rect = await notice.boundingBox();
  expect(rect && rect.x >= 0 && rect.x + rect.width <= 360).toBe(true);
  await notice.getByRole('button', { name: 'Close dialog' }).click();
  await fits(page);
  expect(errors).toEqual([]);
});

for (const [account, paths] of [
  [
    'admin',
    [
      '/admin',
      '/admin/academics',
      '/admin/academics?tab=terms',
      '/admin/academics?tab=offerings',
      '/admin/people',
      '/admin/calendar',
      '/admin/attendance',
      '/admin/results',
      '/admin/finance',
      '/admin/announcements',
      '/admin/datesheets',
      '/admin/reports',
      '/admin/audit',
      '/admin/settings',
      '/admin/notifications',
    ],
  ],
  [
    'staff.registrar',
    [
      '/staff',
      '/staff/registry',
      '/staff/calendar',
      '/staff/announcements',
      '/staff/reports',
      '/staff/notifications',
    ],
  ],
  ['staff.finance', ['/staff/finance']],
  [
    'teacher.ali',
    [
      '/teacher',
      '/teacher/calendar',
      '/teacher/attendance',
      '/teacher/assessments',
      '/teacher/results',
      '/teacher/announcements',
      '/teacher/reports',
      '/teacher/notifications',
    ],
  ],
  [
    'student01',
    [
      '/student',
      '/student/profile',
      '/student/announcements',
      '/student/enrollment',
      '/student/calendar',
      '/student/attendance',
      '/student/results',
      '/student/finance',
      '/student/datesheets',
      '/student/notifications',
    ],
  ],
] as const) {
  test(`${account} active pages fit every breakpoint in both themes`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, account);
    await expect(page.getByRole('heading', { name: /portal$/ })).toBeVisible();
    for (const theme of ['Light', 'Dark'] as const) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.getByRole('button', { name: `${theme} theme`, exact: true }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase());
      for (const path of paths) {
        await page.goto(path);
        await expect(page.getByRole('main')).toBeVisible();
        await fits(page);
      }
    }
    expect(errors).toEqual([]);
  });
}
