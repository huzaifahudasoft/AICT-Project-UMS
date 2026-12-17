import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';

test.use({ trace: 'off', timezoneId: 'America/New_York', viewport: { width: 1440, height: 900 } });
const path = '/student/enrollment';
const dialog = (page: Page) => page.getByRole('dialog');
const eligibleTable = (page: Page) => page.getByRole('table', { name: 'Eligible Sections' });
const offering = (page: Page, code: string) => page.getByRole('row').filter({ hasText: code });
const load = (page: Page) => page.getByRole('progressbar', { name: 'Credit load' });
const mine = (page: Page) => page.getByRole('region', { name: 'My Enrollments' });
const confirm = (page: Page) => dialog(page).getByRole('button', { name: 'Confirm enrollment' });

async function responsive(page: Page) {
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
}

test('F03: student sees campus times, credits, blockers and read-only history through the term picker', async ({
  page,
}) => {
  await signIn(page, 'student01');
  await page
    .getByRole('navigation', { name: 'Portal' })
    .getByRole('link', { name: 'Enrollment' })
    .click();
  await expect(page).toHaveURL(path);
  const banner = page.getByRole('region', { name: 'Term registration' });
  await expect(banner).toContainText('Open');
  await expect(banner.locator('time').first()).toContainText('08:00');
  await expect(page.getByRole('main')).toContainText('Asia/Karachi');
  await expect(load(page)).toHaveAttribute('aria-valuenow', '5');
  await expect(load(page)).toHaveAttribute('aria-valuemax', '18');
  const section = offering(page, 'CS201');
  for (const label of [
    'Ali Raza',
    '3 credits',
    '09:00–10:00',
    'Midterm',
    'Final',
    '1 seat left',
    'Already enrolled',
  ])
    await expect(section).toContainText(label);
  await expect(section.getByRole('button')).toBeDisabled();
  await expect(offering(page, 'EE201')).toContainText('Different program');
  await expect(mine(page).getByRole('button')).toHaveCount(0);
  await expect(mine(page)).toContainText('Results published');
  await responsive(page);
  await page.getByLabel('Search sections').fill('lab');
  await expect(section).toHaveCount(0);
  await expect(offering(page, 'CS202')).toBeVisible();
  await page.getByLabel('Available only').check();
  await expect(page.getByText('No matching sections')).toBeVisible();
  await page.getByText(/Enrollment history/).click();
  await expect(page.getByText('Computing Foundations')).toBeVisible();
  await page.getByLabel('Academic term').selectOption({ label: 'FALL-2025' });
  await expect(page).toHaveURL(/\/student\/enrollment\?termId=/);
  await expect(page.getByText('Closed term · Read-only')).toBeVisible();
  await expect(mine(page)).toContainText('Computing Foundations');
  await expect(page.getByRole('button', { name: /Enroll in|Request withdrawal/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Current registration' }).click();
  await expect(eligibleTable(page)).toBeVisible();
});

test('closed or upcoming windows block registration but preserve the student’s own sections', async ({
  page,
}) => {
  await signIn(page, 'student11', undefined, path);
  await expect(eligibleTable(page)).toBeVisible();
  const row = offering(page, 'EE201');
  await expect(row).toContainText('Registration closed');
  await expect(row.getByRole('button')).toBeDisabled();
  await expect(mine(page)).toContainText('Circuit Analysis');
  await expect(mine(page).getByRole('button', { name: 'Request withdrawal' })).toBeEnabled();
  await page.route('**/api/v1/enrollments/eligible', (route) => route.abort());
  await page.getByRole('button', { name: 'Refresh enrollment' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Could not load this view');
  await expect(eligibleTable(page)).toHaveCount(0);
  await page.unroute('**/api/v1/enrollments/eligible');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(row).toBeVisible();
});

test('teacher and Admin can search scoped rosters and dismiss back to their section', async ({
  page,
}) => {
  for (const login of ['teacher.ali', 'admin']) {
    await signIn(page, login, undefined, path);
    await expect(page).toHaveURL(login === 'admin' ? '/admin' : '/teacher');
    const trigger = page.getByRole('button', { name: /View roster for CS201/ });
    await trigger.click();
    const panel = dialog(page);
    await expect(panel.getByRole('table', { name: 'Section roster' })).toContainText('Zoya Karim');
    await expect(panel).toContainText('STUDENT01');
    await expect(panel).toContainText('Enrolled');
    await expect(panel).not.toContainText(/@example|phone|address|STUDENT11/i);
    await responsive(page);
    await panel.getByLabel('Search roster').fill('student02');
    await expect(panel).toContainText('Ibrahim Aziz');
    await expect(panel).not.toContainText('Zoya Karim');
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    if (login === 'teacher.ali')
      await expect(page.getByRole('button', { name: /roster for EE/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL('/login');
  }
});

async function capacity(admin: Page, value: number) {
  const lab = offering(admin, 'CS202');
  await lab.getByRole('button').click();
  const form = dialog(admin);
  await form.getByRole('button', { name: 'Edit capacity' }).click();
  await form.getByLabel('Capacity').fill(String(value));
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(form).toHaveCount(0);
  await expect(lab).toContainText(`/ ${String(value)}`);
}

test('T03: race for the final seat, retry a lost confirmation and request withdrawal without releasing the seat', async ({
  page: admin,
  browser,
}) => {
  test.setTimeout(90_000);
  await signIn(admin, 'admin', undefined, '/admin/academics?tab=offerings');
  await capacity(admin, 2);
  const gate = Promise.withResolvers<undefined>();
  const attempts: { page: Page; status: number; key: string | undefined }[] = [];
  let pending = 0;
  const pages = await Promise.all(
    ['student08', 'student09'].map(async (login) => {
      const page = await browser.newPage({
        baseURL: new URL(admin.url()).origin,
        viewport: { width: 360, height: 800 },
        colorScheme: 'dark',
      });
      await signIn(page, login, undefined, path);
      const lab = offering(page, 'CS202');
      await expect(lab).toContainText('1 seat left');
      await lab.getByRole('button', { name: /Enroll in CS202/ }).click();
      await expect(dialog(page)).toContainText('Credit load after enrollment: 5 / 18');
      await page.route('**/api/v1/enrollments', async (route) => {
        pending++;
        await gate.promise;
        const response = await route.fetch({ timeout: 15_000 });
        const key = route.request().headers()['idempotency-key'];
        const first = !attempts.some((r) => r.page === page);
        attempts.push({ page, status: response.status(), key });
        if (first && response.status() === 201) await route.abort('failed');
        else await route.fulfill({ response });
      });
      return page;
    }),
  );
  try {
    const clicks = Promise.all(pages.map((page) => confirm(page).click()));
    await expect.poll(() => pending).toBe(2);
    gate.resolve(undefined);
    await clicks;
    await expect.poll(() => attempts.map((a) => a.status).sort()).toEqual([201, 409]);
    const first = attempts.find((a) => a.status === 201);
    const loser = attempts.find((a) => a.status === 409)?.page;
    if (!first || !loser) throw new Error('Expected exactly one winner.');
    const winner = first.page;
    await expect(dialog(loser).getByRole('alert')).toContainText('No seats remain');
    await expect(dialog(loser)).not.toContainText(/STUDENT0|Rayan|Iman/i);
    await loser.keyboard.press('Escape');
    await expect(offering(loser, 'CS202')).toContainText('Section full');
    await expect(load(loser)).toHaveAttribute('aria-valuenow', '3');
    await expect(dialog(winner).getByRole('alert')).toContainText('Confirmation not received');
    await confirm(winner).click();
    await expect(winner.getByText(/Enrollment confirmed for CS202/)).toBeVisible();
    expect(first.key).toMatch(/^[a-f\d-]{36}$/);
    expect(attempts[2]).toMatchObject({ key: first.key, status: 201 });
    await expect(load(winner)).toHaveAttribute('aria-valuenow', '5');
    await expect(offering(winner, 'CS202')).toContainText('Already enrolled');
    await expect(mine(winner)).toContainText('Programming Lab');
    await mine(winner).getByRole('button', { name: 'Request withdrawal' }).click();
    const form = dialog(winner);
    await form.getByRole('button', { name: 'Submit request' }).click();
    await expect(form.getByRole('alert')).toContainText('Explain why');
    await form.getByLabel('Details').fill('Change to my study plan.');
    await form.getByRole('button', { name: 'Submit request' }).click();
    await expect(mine(winner)).toContainText(/Withdrawal pending · CASE-\d+/);
    await expect(load(winner)).toHaveAttribute('aria-valuenow', '5');
    await winner.getByRole('link', { name: 'View calendar' }).click();
    await expect(winner.getByRole('main')).toContainText('CS202');
    await admin.reload();
    await expect(offering(admin, 'CS202')).toContainText('2 / 2');
    await offering(admin, 'CS202').getByRole('button').click();
    await dialog(admin).getByRole('tab', { name: 'Roster' }).click();
    await expect(dialog(admin)).toContainText('2 students');
    await expect(dialog(admin)).toContainText(pages[0] === winner ? 'STUDENT08' : 'STUDENT09');
    await expect(dialog(admin)).not.toContainText('study plan');
  } finally {
    gate.resolve(undefined);
    await Promise.all(pages.map((page) => page.unrouteAll({ behavior: 'ignoreErrors' })));
    await Promise.all(pages.map((page) => page.close()));
    await admin.reload();
    await capacity(admin, 30);
  }
});
