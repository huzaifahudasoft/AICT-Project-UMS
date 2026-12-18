import { expect, test } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';

for (const role of ['Admin', 'Staff', 'Teacher', 'Student'] as const) {
  test(`${role} dashboard is accessible and responsive without browser errors`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    const response = await page.goto('/login');
    expect(response?.headers()['x-content-type-options']).toBe('nosniff');
    expect(response?.headers()['x-frame-options']).toBe('DENY');
    expect(response?.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(response?.headers()['permissions-policy']).toContain('camera=()');
    expect(response?.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
    const health = await page.request.get('/api/v1/health');
    expect(health.headers()['x-frame-options']).toBe('DENY');
    expect(health.headers()['x-content-type-options']).toBe('nosniff');
    await page
      .getByRole('region', { name: 'Demo Quick Fill' })
      .getByRole('button', { name: role, exact: true })
      .click();
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: `${role} portal` })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('main')).toHaveAttribute('id', 'main');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toHaveAttribute(
      'href',
      '#main',
    );
    for (const width of [360, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    await expect(page.getByRole('button', { name: /Notifications, \d+ unread/ })).toBeVisible();
    await page.setViewportSize({ width: 360, height: 850 });
    await page.getByRole('button', { name: 'Open menu' }).click();
    await expect(page.getByRole('button', { name: 'Close menu' })).toBeVisible();
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  });
}

test('student datesheet, transcript and voucher print without portal chrome', async ({ page }) => {
  await signIn(page, 'student02', undefined, '/student/calendar');
  await page.getByRole('tab', { name: /Midterm.*Final Datesheet/ }).click();
  await expect(page.getByRole('table', { name: /Midterm.*Final Datesheet/ })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('table', { name: /Midterm.*Final Datesheet/ })).toBeVisible();
  await expect(page.locator('header')).toBeHidden();
  await expect(page.locator('aside')).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Print Datesheet', includeHidden: true }),
  ).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await page.goto('/student/results');
  await expect(page.getByRole('heading', { name: 'Official Transcript' })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('heading', { name: 'Official Transcript' })).toBeVisible();
  await expect(page.locator('header')).toBeHidden();
  await expect(page.locator('.transcript table').first()).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
  await page.goto('/student/finance');
  await page.getByRole('link', { name: /DEMO-STUDENT02/ }).click();
  await expect(page.locator('.voucher')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.voucher')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Fee lines' })).toBeVisible();
  await expect(page.locator('header')).toBeHidden();
  await expect(
    page.getByRole('button', { name: /Print Voucher/, includeHidden: true }),
  ).toBeHidden();
});

test('fresh theme follows OS once and exposes only light and dark choices', async ({
  page,
  context,
}) => {
  for (const scheme of ['dark', 'light'] as const) {
    await context.clearCookies();
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/login');
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    await expect(page.getByRole('button', { name: 'System theme' })).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: `${scheme === 'dark' ? 'Dark' : 'Light'} theme` }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveTitle(/UMS/);
    await expect(page.getByText('Campus Atlas')).toHaveCount(0);
  }
});

for (const [role, account] of [
  ['admin', 'admin'],
  ['teacher', 'teacher.ali'],
  ['staff', 'staff.registrar'],
  ['student', 'student01'],
] as const) {
  test(`${role} navigation hides retired workspaces and legacy URLs redirect`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, account);
    await expect(page).toHaveURL(`/${role}`);
    const nav = page.getByRole('navigation', { name: 'Portal' });
    await expect(
      nav.getByRole('link', { name: /Service cases|Course feedback|Case triage/i }),
    ).toHaveCount(0);
    if (role === 'student') {
      await expect(nav.getByRole('link', { name: /Weekly agenda|Notices/i })).toHaveCount(0);
      await expect(nav.getByRole('link', { name: 'Timetable' })).toBeVisible();
      const links = await nav.getByRole('link').allTextContents();
      expect(links.indexOf('DateSheet')).toBe(links.indexOf('My profile') - 1);
    }
    if (role === 'teacher') {
      await expect(nav.getByRole('link', { name: /Today.s classes|My sections/i })).toHaveCount(0);
      await expect(nav.getByRole('link', { name: 'Classes' })).toBeVisible();
    }
    if (role === 'admin' || role === 'student') {
      await nav.getByRole('link', { name: 'DateSheet' }).click();
      await expect(page).toHaveURL(`/${role}/datesheets`);
      await expect(page.getByRole('heading', { name: 'DateSheet' })).toBeVisible();
    }
    for (const feature of ['cases', 'qa']) {
      await page.goto(`/${role}/${feature}`);
      await expect(page).toHaveURL(`/${role}`);
    }
  });
}
