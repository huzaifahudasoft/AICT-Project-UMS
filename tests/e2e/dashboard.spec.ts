import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { signIn } from '../helpers/browserAuth';

test.use({ trace: 'off' });

async function openDashboard(page: Page, login: string, role: string) {
  const response = page.waitForResponse('**/api/v1/dashboard');
  await signIn(page, login);
  await expect(page).toHaveURL(`/${role.toLowerCase()}`);
  await expect(page.getByRole('heading', { name: `${role} portal` })).toBeVisible();
  expect((await response).status()).toBe(200);
  await expect(page.locator('.kpi').first()).toBeVisible();
}
async function responsive(page: Page) {
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    const layout = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      topbar: document.querySelector('header')?.offsetHeight,
      rail: document.querySelector('aside')?.offsetWidth,
      columns: new Set(
        Array.from(document.querySelectorAll('.kpi'), (el) => el.getBoundingClientRect().x),
      ).size,
    }));
    expect(layout.width).toBeLessThanOrEqual(width);
    expect(layout.topbar).toBe(64);
    expect(layout.rail).toBe(width === 1440 ? 248 : width === 768 ? 72 : 0);
    expect(layout.columns).toBe(
      Math.min(await page.locator('.kpi').count(), width === 360 ? 1 : width === 768 ? 2 : 4),
    );
  }
}

test('Admin sees labeled enrollment and PKR charts with equivalent tables and can change term', async ({
  page,
}) => {
  await openDashboard(page, 'admin', 'Admin');
  await expect(page.locator('#approvals')).not.toContainText('DEMO-CASE-01');
  await expect(page.locator('#fees')).toContainText('PKR 150,000');
  await expect(page.locator('#enrollment')).toContainText('Data Structures');
  await responsive(page);
  for (const name of ['enrollment by section', 'fee summary'])
    await page.getByRole('button', { name: `Show ${name} table` }).click();
  const fees = page.getByRole('table', { name: 'Fee summary' });
  await expect(fees.getByRole('row', { name: 'Outstanding PKR 75,000' })).toBeVisible();
  const enrollment = page.getByRole('table', { name: 'Enrollment by section' });
  await expect(enrollment.getByRole('row', { name: /CS201.*Data Structures 9 10/ })).toBeVisible();
  await page.getByLabel('Academic term').selectOption({ label: 'FALL-2025' });
  await expect(page).toHaveURL(/termId=[0-9a-f]{24}$/);
  await expect(page.locator('#enrollment')).toContainText('Computing Foundations');
  await expect(page.getByText('No invoices issued')).toBeVisible();
  await expect(page.getByText('CS201', { exact: false })).toHaveCount(0);
});

test('Teacher sees only assigned rosters, missing sheets and publication progress', async ({
  page,
}) => {
  await openDashboard(page, 'teacher.ali', 'Teacher');
  await expect(page.locator('#today')).toContainText('09:00–10:00');
  await expect(page.locator('#today')).toContainText('LAB-01');
  await expect(page.locator('#sections')).toContainText('9 / 10');
  await expect(page.locator('#results')).toContainText('10 / 10');
  await expect(page.locator('#missing')).toContainText('Programming Lab');
  await expect(page.getByText('Circuit Analysis')).toHaveCount(0);
  await responsive(page);
  await page.setViewportSize({ width: 768, height: 850 });
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(page.getByRole('link', { name: 'Classes', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'My sections', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  const showAll = page.getByRole('button', { name: /Show all \d+ sheets/ });
  if (await showAll.count()) await showAll.click();
  await expect(page.locator('#missing li').last()).toBeVisible();
});

test('Student can open dated evidence for the seeded short attendance warning', async ({
  page,
}) => {
  await openDashboard(page, 'student02', 'Student');
  await expect(page.locator('#attendance')).toContainText('60.00%');
  await expect(page.locator('#fees')).toContainText('PKR 25,000');
  await expect(page.locator('#enrollment')).toContainText('Enrollment: Open');
  await expect(page.locator('#agenda')).toContainText('Today’s Classes');
  await expect(page.locator('#notices')).toContainText('Data Structures lab preparation');
  await responsive(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('link', { name: 'Timetable' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Weekly agenda' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page
    .locator('#attendance')
    .getByRole('button', { name: /Data Structures/ })
    .click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto('/student/attendance');
  await page.locator('details[aria-label="CS201 attendance"] summary').click();
  const evidence = page.getByRole('table', { name: 'CS201 meeting history' });
  await expect(evidence.locator('time[datetime]')).toHaveCount(5);
  await expect(evidence.getByText('Absent')).toHaveCount(2);
  await page.goto('/student');
  await page.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  await expect(page.getByRole('dialog')).toContainText('Short attendance');
});

test('Staff gets only the registrar’s department tools and filtered work', async ({ page }) => {
  await openDashboard(page, 'staff.registrar', 'Staff');
  await expect(page.getByText('Computer Science', { exact: true })).toBeVisible();
  await expect(page.getByText('cases.triage')).toHaveCount(0);
  await expect(page.locator('#work')).not.toContainText('Claim case');
  await expect(
    page.getByRole('link', { name: /Fee drafts|Receipt posting|People|Results/ }),
  ).toHaveCount(0);
  await responsive(page);
  await page
    .getByRole('navigation', { name: 'Portal' })
    .getByRole('link', { name: 'Calendar drafts' })
    .click();
  await expect(page.getByRole('heading', { name: 'Nothing waiting' })).toBeVisible();
  await page.getByRole('link', { name: 'All queues' }).click();
  await expect(page.getByText('DEMO-CASE-01')).toHaveCount(0);
  await page.goto('/staff?tool=finance.post');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
  await expect(page.getByText('Outstanding voucher')).toHaveCount(0);
});

test('a failed dashboard read offers a retry without exposing stale records', async ({ page }) => {
  await openDashboard(page, 'teacher.sara', 'Teacher');
  await expect(page.locator('#sections')).toContainText('Circuit Analysis');
  await page.route('**/api/v1/dashboard', (route) => route.abort('failed'));
  await page.getByRole('button', { name: 'Refresh dashboard' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Could not load this view');
  await expect(page.locator('#sections')).toHaveCount(0);
  await page.unroute('**/api/v1/dashboard');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#sections')).toContainText('Circuit Analysis');
});

test('Light and Dark persist in the account and SSR at first paint', async ({ page }) => {
  await openDashboard(page, 'student01', 'Student');
  await expect(page.locator('#results')).toContainText('3.58');
  await expect(page.locator('#results')).toContainText('3.36');
  await expect(page.getByRole('link', { name: 'View evidence' })).toHaveCount(0);
  await page.addInitScript(() => {
    sessionStorage.removeItem('firstCanvas');
    function capture() {
      const root = document.querySelector('html');
      const token = root && getComputedStyle(root).getPropertyValue('--canvas').trim();
      if (token) sessionStorage.setItem('firstCanvas', token.toLowerCase());
      else requestAnimationFrame(capture);
    }
    requestAnimationFrame(capture);
  });
  const body = page.locator('body');
  const light = page.getByRole('button', { name: 'Light theme' });
  if ((await light.getAttribute('aria-pressed')) !== 'true') {
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH',
    );
    await light.click();
    expect((await response).status()).toBe(200);
  }
  for (const [theme, canvas, background, os] of [
    ['Dark', '#0b1220', 'rgb(11, 18, 32)', 'light'],
    ['Light', '#f4f7fb', 'rgb(244, 247, 251)', 'dark'],
  ] as const) {
    await page.emulateMedia({ colorScheme: os });
    const patch = page.waitForResponse(
      (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: `${theme} theme` }).click();
    expect((await patch).status()).toBe(200);
    await expect(body).toHaveCSS('background-color', background);
    const response = await page.reload();
    expect((await response?.text())?.match(/<html[^>]+data-theme="(\w+)"/)?.[1]).toBe(
      theme.toLowerCase(),
    );
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem('firstCanvas')))
      .toBe(canvas);
    await expect(body).toHaveCSS('background-color', background);
    const me = await page.request.get('/api/v1/me');
    expect(
      z.object({ data: z.object({ theme: z.string() }) }).parse(await me.json()).data.theme,
    ).toBe(theme.toUpperCase());
    await page.emulateMedia({ media: 'print' });
    await expect(body).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await page.emulateMedia({ media: 'screen' });
  }
  await expect(page.getByRole('button', { name: 'System theme' })).toHaveCount(0);
});

test('Admin quick-create gives new Staff contact guidance but no delegated queues', async ({
  page,
}) => {
  test.slow();
  await openDashboard(page, 'admin', 'Admin');
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByText('Create', { exact: true }).click();
  await page.getByRole('link', { name: 'Staff account' }).click();
  const form = page.getByRole('dialog');
  await expect(form.getByRole('combobox', { name: 'Role', exact: true })).toHaveValue('STAFF');
  const id = `desk-${randomUUID()}`;
  await form.getByLabel('Full name').fill('New Desk User');
  await form.getByLabel('Email').fill(`${id}@example.test`);
  await form.getByLabel('Roll / employee ID').fill(id);
  await form.getByLabel('Department').selectOption({ label: 'Computer Science' });
  await form.getByRole('button', { name: 'Create user' }).click();
  const initial = await form.locator('code').innerText();
  await form.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page
    .getByRole('dialog', { name: 'Menu' })
    .getByRole('button', { name: 'Sign out' })
    .click();
  await expect(page).toHaveURL('/login');
  await signIn(page, id, initial);
  const replacement = `Aa1!${randomUUID()}`;
  await page.getByLabel('Temporary password', { exact: true }).fill(initial);
  await page.getByLabel('New password', { exact: true }).fill(replacement);
  await page.getByLabel('Confirm new password', { exact: true }).fill(replacement);
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page).toHaveURL('/staff');
  await expect(page.getByText(/Contact your Admin/)).toBeVisible();
  await expect(page.locator('.kpi')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('navigation', { name: 'Portal' }).getByRole('link')).toHaveText([
    'Overview',
    'Announcements',
    'My profile',
    'Change password',
  ]);
});
