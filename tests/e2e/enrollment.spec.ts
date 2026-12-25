import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../helpers/browserAuth';

test.use({ trace: 'off', timezoneId: 'America/New_York', viewport: { width: 1440, height: 900 } });
const path = '/student/enrollment';
const dialog = (page: Page) => page.getByRole('dialog');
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

test('student sees a clean semester history with only enrolled course details', async ({
  page,
}) => {
  await signIn(page, 'student01', undefined, path);
  const info = page.getByRole('region', { name: 'Student and term information' });
  await expect(info).toContainText('Inprogress Credit');
  await expect(info).toContainText('5');
  const semester = page.getByRole('combobox', { name: 'Semester', exact: true });
  await expect(semester).toHaveValue('2');
  await expect(semester.locator('option')).toHaveText(['Semester 1', 'Semester 2']);
  const course = page.getByRole('article', { name: 'CS201 enrollment' });
  for (const value of ['Data Structures', 'CS201', 'Credit Hours', '3', 'Ali Raza', 'Section'])
    await expect(course).toContainText(value);
  await expect(page.getByRole('main')).not.toContainText(
    /Asia\/Karachi|seat|registration window|midterm|final/i,
  );
  await expect(page.getByRole('button', { name: /Enroll|withdrawal/i })).toHaveCount(0);
  await responsive(page);
  await semester.selectOption('1');
  await expect(page.getByText('Computing Foundations')).toBeVisible();
  await expect(page.getByRole('article', { name: 'CS201 enrollment' })).toHaveCount(0);
});

test('students with no current registration still see their own courses', async ({ page }) => {
  await signIn(page, 'student11', undefined, path);
  await expect(page.getByText('Circuit Analysis')).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/Asia\/Karachi|Registration closed|seat/i);
  await responsive(page);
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

// Registration actions are intentionally hidden; concurrency remains covered by API tests.
test.skip('T03: race for the final seat, retry a lost confirmation and request withdrawal without releasing the seat', async ({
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
