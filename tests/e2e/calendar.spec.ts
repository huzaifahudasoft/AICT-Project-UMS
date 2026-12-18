import { expect, test, type Page } from '@playwright/test';
import { parseCampusDate, utcToCampus } from '../../src/lib/time';
import { signIn } from '../helpers/browserAuth';

test.use({ trace: 'off', timezoneId: 'America/New_York', viewport: { width: 1440, height: 900 } });
const dialog = (page: Page) => page.getByRole('dialog');
const grid = (page: Page) => page.getByRole('table', { name: 'Week Grid' });
const sheet = (page: Page) => page.getByRole('table', { name: /Midterm.*Final Datesheet/ });
const examTab = (page: Page) => page.getByRole('tab', { name: /Midterm.*Final Datesheet/ });
const lesson = (page: Page, time: string) =>
  grid(page).getByRole('article').filter({ hasText: time });
const roles = {
  Admin: 'admin',
  Teacher: 'teacher.ali',
  Staff: 'staff.registrar',
  Student: 'student01',
};

async function quickFill(page: Page, role: keyof typeof roles) {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByRole('combobox')).toHaveCount(0);
  const bar = page.getByRole('region', { name: 'Demo Quick Fill' });
  await expect(bar).toContainText('Password: Campus@2026');
  await expect(bar.getByRole('button')).toHaveCount(4);
  const button = bar.getByRole('button', { name: role, exact: true });
  await expect(button).toHaveAttribute('type', 'button');
  await button.click();
  await expect(page.getByLabel('Email or roll/employee ID')).toHaveValue(
    `${roles[role]}@example.test`,
  );
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('Campus@2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: `${role} portal` })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Portal' })
    .getByRole('link', {
      name: role === 'Student' ? 'Timetable' : role === 'Teacher' ? 'Classes' : 'Calendar',
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(`/${role.toLowerCase()}/calendar`);
  if (role === 'Student' || role === 'Teacher')
    await expect(page.getByRole('main')).not.toContainText('Asia/Karachi');
  else await expect(page.getByRole('main')).toContainText('Asia/Karachi');
  await expect(grid(page)).toBeVisible();
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
}

async function noOverflow(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
}

test('F05: demo quick-fill through Staff drafting, Admin publication and both read-only calendars', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await quickFill(page, 'Staff');
  await page.getByRole('button', { name: 'Create Draft Slot' }).click();
  const form = dialog(page);
  const offerings = form.getByLabel('Offering');
  await offerings.selectOption({ label: 'CS201 · Section A · Data Structures' });
  await expect(offerings).not.toContainText('EE201');
  await form
    .getByRole('combobox', { name: 'Room', exact: true })
    .selectOption({ label: 'C-12 · 50 seats' });
  await expect(form.getByLabel('Kind')).toHaveValue('CLASS');
  await form.getByLabel('Weekday').selectOption('3');
  const occupied = form.getByRole('region', { name: 'Published occupancy' });
  await expect(occupied).toContainText('Room & teacher');
  await expect(occupied).toContainText('09:00–10:00');
  await form.getByLabel('Start time').fill('15:00');
  await form.getByLabel('End time').fill('16:00');
  await form.getByRole('button', { name: 'Save draft' }).click();
  const draft = lesson(page, '15:00–16:00');
  await expect(draft).toContainText('DRAFT');
  await expect(draft.getByRole('button', { name: 'Publish' })).toHaveCount(0);
  await draft.getByRole('button', { name: 'Edit' }).click();
  await form.getByLabel('End time').fill('16:15');
  await form.getByRole('button', { name: 'Save draft' }).click();
  const revised = lesson(page, '15:00–16:15');
  await expect(revised).toContainText('DRAFT');
  await logout(page);

  await quickFill(page, 'Admin');
  await expect(revised).toContainText('DRAFT');
  await revised.getByRole('button', { name: 'Publish' }).click();
  await form.getByRole('button', { name: 'Publish slot' }).click();
  await expect(revised).toContainText('PUBLISHED');
  await logout(page);

  for (const role of ['Student', 'Teacher'] as const) {
    await quickFill(page, role);
    if (role === 'Student') {
      const card = grid(page)
        .getByRole('article')
        .filter({ hasText: 'Data Structures' })
        .filter({ hasText: 'C-12' })
        .first();
      await expect(card).toContainText('Ali Raza');
      await expect(card.locator('p')).toHaveCount(3);
      await expect(card).not.toContainText(/PUBLISHED|Section|CS201/);
    } else {
      const teacherCard = grid(page)
        .getByRole('article')
        .filter({ hasText: 'Data Structures' })
        .filter({ hasText: 'C-12' })
        .first();
      await expect(teacherCard).not.toContainText('PUBLISHED');
      await expect(teacherCard).toContainText('Section A');
      await expect(teacherCard).toContainText('Class');
    }
    await expect(grid(page).getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Create Draft Slot' })).toHaveCount(0);
    await examTab(page).click();
    for (const kind of ['MIDTERM', 'FINAL']) {
      const row = sheet(page).getByRole('row').filter({ hasText: kind });
      await expect(row).toContainText('CS201 · Section A');
      await expect(row).toContainText('AUD-A');
      await expect(row).toContainText('13:00–14:30');
      await expect(row.locator('time[datetime]')).toHaveCount(1);
    }
    await logout(page);
  }
});

test('T05: a versioned replacement retains inputs on conflict; cancellation protects the last class', async ({
  page,
}) => {
  await signIn(page, 'admin', undefined, '/admin/calendar');
  const entry = lesson(page, '10:00–11:00');
  const replace = entry.getByRole('button', { name: 'Replace' });
  await replace.click();
  const form = dialog(page);
  const start = form.getByLabel('Start time');
  const room = form.getByRole('combobox', { name: 'Room', exact: true });
  await expect(start).toHaveValue('10:00');
  await expect(form.getByLabel('Offering')).toBeDisabled();
  await expect(room.locator('option:checked')).toContainText('LAB-01');
  const first = await form.getByLabel('Effective from').inputValue();
  await room.selectOption({ label: 'C-12 · 50 seats' });
  await start.fill('09:55');
  await expect(form.getByRole('region', { name: 'Published occupancy' })).toContainText('Overlap');
  const attempt = page.waitForResponse('**/calendar/slots/*/replace');
  await form.getByRole('button', { name: 'Publish replacement' }).click();
  const response = await attempt;
  expect(response.status()).toBe(409);
  expect(response.request().headers()['if-match']).toBe('"1"');
  const alert = form.getByRole('alert');
  await expect(alert).toContainText('Room conflict');
  await expect(alert).toContainText(first);
  await expect(alert).toContainText('09:55–11:00');
  await expect(form).not.toContainText(/Zoya|Karim|student01|@example|studentId|rollOrEmpId/i);
  await expect(start).toHaveValue('09:55');
  await expect(room.locator('option:checked')).toContainText('C-12');
  page.once('dialog', (prompt) => void prompt.accept());
  await page.keyboard.press('Escape');
  await expect(replace).toBeFocused();
  await entry.getByRole('button', { name: 'Cancel' }).click();
  await form.getByRole('button', { name: 'Cancel slot' }).click();
  await expect(alert).toContainText('Publish a replacement before removing the last future class.');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(entry).toContainText('LAB-01');
  await expect(entry).toContainText('PUBLISHED');
});

test('F05: responsive Monday–Sunday grid, date groups, keyboard controls and a white printable datesheet', async ({
  page,
}) => {
  await signIn(page, 'student01', undefined, '/student/calendar');
  await expect(page).toHaveURL('/student/calendar');
  await page.goto('/student/agenda');
  await expect(page).toHaveURL('/student/calendar');
  await expect(page.getByRole('main')).not.toContainText('Asia/Karachi');
  const week = grid(page);
  const agenda = page.getByRole('region', { name: 'Agenda List' });
  await expect(week.getByRole('columnheader')).toHaveCount(8);
  await expect(week.getByRole('columnheader').nth(1)).toContainText('Monday');
  await expect(week.getByRole('columnheader').last()).toContainText('Sunday');
  await noOverflow(page, 1440);
  await page.getByRole('button', { name: 'Agenda List' }).press('Enter');
  await expect(agenda).toBeVisible();
  await page.getByRole('button', { name: 'Week Grid' }).press('Space');
  await expect(week).toBeVisible();
  await page.setViewportSize({ width: 768, height: 860 });
  await expect(week).toBeVisible();
  const badges = week.getByText('PUBLISHED', { exact: true });
  expect(await badges.evaluateAll((items) => items.every((item) => item.clientHeight < 30))).toBe(
    true,
  );
  await noOverflow(page, 768);
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(week).toHaveCount(0);
  const group = agenda.getByRole('region').filter({ hasText: 'Programming Lab' });
  await expect(group.locator('h3 time[datetime]')).toHaveCount(1);
  await expect(group).toContainText('Ali Raza');
  await expect(group.getByRole('article').first().locator('p')).toHaveCount(3);
  await expect(group).toContainText('LAB-01');
  await noOverflow(page, 360);
  await page.getByRole('tab', { name: 'Weekly Classes' }).press('ArrowRight');
  await expect(examTab(page)).toBeFocused();
  await expect(sheet(page)).toContainText('FINAL');
  await noOverflow(page, 360);
  await page.evaluate(() => {
    window.print = () => {
      document.body.dataset.print = 'called';
    };
  });
  await page.getByRole('button', { name: 'Print Datesheet' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-print', 'called');
  await page.emulateMedia({ colorScheme: 'dark', media: 'print' });
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.locator('button:visible, nav:visible, header:visible')).toHaveCount(0);
  await expect(sheet(page).locator('thead')).toHaveCSS('display', 'table-header-group');
});

test('Admin schedules, revises and cancels an exam while closed terms stay read-only', async ({
  page,
}) => {
  await signIn(page, 'admin', undefined, '/admin/calendar');
  await examTab(page).click();
  await page.getByRole('button', { name: 'Create Draft Slot' }).click();
  const form = dialog(page);
  await form.getByLabel('Offering').selectOption({ label: 'CS202 · Section A · Programming Lab' });
  await form
    .getByRole('combobox', { name: 'Room', exact: true })
    .selectOption({ label: 'AUD-A · 120 seats' });
  await form.getByLabel('Kind').selectOption('FINAL');
  const date = parseCampusDate(utcToCampus(new Date()).date).add({ days: 8 }).toString();
  await form.getByLabel('Exam date').fill(date);
  await expect(form.getByLabel('Weekday')).toHaveCount(0);
  await form.getByLabel('Start time').fill('17:00');
  await form.getByLabel('End time').fill('18:00');
  await form.getByRole('button', { name: 'Save draft' }).click();
  const row = sheet(page).getByRole('row').filter({ hasText: 'CS202' });
  await row.getByRole('button', { name: 'Publish' }).click();
  await form.getByRole('button', { name: 'Publish slot' }).click();
  await row.getByRole('button', { name: 'Replace' }).click();
  await expect(form.getByLabel('Exam date')).toHaveValue(date);
  await form.getByLabel('End time').fill('18:30');
  await form.getByRole('button', { name: 'Publish replacement' }).click();
  await expect(row).toContainText('17:00–18:30');
  await row.getByRole('button', { name: 'Cancel' }).click();
  await form.getByRole('button', { name: 'Cancel slot' }).click();
  await expect(row).toHaveCount(0);
  await page.getByLabel('Academic term').selectOption({ label: 'FALL-2025' });
  await expect(page).toHaveURL(/\/admin\/calendar\?termId=/);
  await expect(page.getByRole('heading', { name: 'No classes this week' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create Draft Slot' })).toHaveCount(0);
});

test('Staff without calendar.draft cannot access or load the calendar through a deep link', async ({
  page,
}) => {
  const reads: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/v1/calendar')) reads.push(req.url());
  });
  await signIn(page, 'staff.finance', undefined, '/staff/calendar');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Calendar/ })).toHaveCount(0);
  await expect(page.getByRole('tablist')).toHaveCount(0);
  expect(reads).toEqual([]);
});
