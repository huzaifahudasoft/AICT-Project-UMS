import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { parseCampusDate, utcToCampus } from '../../src/lib/time';
import { signIn } from '../helpers/browserAuth';

test.use({ trace: 'off', timezoneId: 'America/New_York' });
const day = (offset: number) =>
  parseCampusDate(utcToCampus(new Date()).date).add({ days: offset }).toString();
const modal = (page: Page) => page.getByRole('dialog');
const button = (page: Page, name: string) => modal(page).getByRole('button', { name, exact: true });
const select = (page: Page, name: string, label: string) =>
  modal(page).getByRole('combobox', { name, exact: true }).selectOption({ label });
const bscs = 'BSCS · BS Computer Science';
const bsee = 'BSEE · BS Electrical Engineering';

async function enter(page: Page, tab: string) {
  await signIn(page, 'admin', undefined, `/admin/academics?tab=${tab}`);
  await expect(page.getByRole('heading', { name: 'Academics' })).toBeVisible();
}
async function widths(page: Page) {
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  }
}

test('F02: create a term, configure an active campus window, and draft and edit a matching offering', async ({
  page,
}) => {
  test.setTimeout(60000);
  await signIn(page, 'admin');
  await page.getByRole('link', { name: 'Academics' }).click();
  await page.getByRole('link', { name: /Terms & windows/i }).click();
  const code = `FALL-${randomUUID().slice(0, 6).toUpperCase()}`;
  const form = modal(page);
  await page.getByRole('button', { name: 'Create draft term' }).click();
  await form.getByLabel('Term code').fill(code.toLowerCase());
  await form.getByLabel('Start date').fill(day(70));
  await form.getByLabel('End date').fill(day(160));
  await expect(form.getByLabel('Time zone')).toHaveValue('Asia/Karachi');
  await select(page, 'Policy revision', 'DEFAULT-2026 · Rev. 1');
  await button(page, 'Create draft term').click();
  const term = page.getByRole('row').filter({ hasText: code });
  await expect(term).toContainText('Draft');
  await term.getByRole('button').click();
  await button(page, 'Activate term').click();
  await button(page, 'Activate term').click();
  await expect(form.getByRole('alert')).toContainText('SPRING-2026 is already active');
  await button(page, 'Cancel').click();
  const windows = page.getByRole('region', { name: 'Enrollment windows' });
  await windows.getByRole('button', { name: 'Configure window' }).click();
  await select(page, 'Program', bsee);
  const start = `${day(2)}T08:30`;
  const end = `${day(7)}T17:45`;
  await form.getByLabel('Opens at').fill(start);
  await form.getByLabel('Closes at').fill(end);
  await button(page, 'Save window').click();
  const period = windows.getByRole('listitem').filter({ hasText: 'BSEE' });
  await expect(period).toContainText('Upcoming');
  await expect(period.locator('time').first()).toHaveAttribute(
    'datetime',
    `${day(2)}T03:30:00.000Z`,
  );
  await page.reload();
  await period.getByRole('button', { name: 'Edit BSEE window' }).click();
  await expect(form.getByLabel('Opens at')).toHaveValue(start);
  await expect(form.getByLabel('Closes at')).toHaveValue(end);
  await button(page, 'Cancel').click();
  await term.getByRole('button').click();
  await form.getByRole('link', { name: 'View offerings' }).click();
  await expect(page.getByLabel('Filter by term').locator('option:checked')).toHaveText(code);
  await page.getByRole('button', { name: 'Create draft offering' }).click();
  await expect(form.getByRole('combobox', { name: 'Term' }).locator('option:checked')).toHaveText(
    code,
  );
  await select(page, 'Program', bsee);
  await select(page, 'Course', 'EE201 · Circuit Analysis');
  await select(page, 'Program', bscs);
  await expect(form.getByRole('option', { name: /EE201/ })).toHaveCount(0);
  await expect(form.getByRole('combobox', { name: 'Course' })).toHaveValue('');
  await select(page, 'Course', 'CS203 · Discrete Mathematics');
  await select(page, 'Teacher', 'Ali Raza');
  await select(page, 'Semester', '3');
  await form.getByLabel('Section').fill('b');
  await form.getByLabel('Capacity').fill('22');
  await button(page, 'Create draft offering').click();
  const offering = page.getByRole('row').filter({ hasText: 'CS203 · B' });
  await expect(offering).toContainText('Ali Raza');
  await offering.getByRole('button').click();
  await button(page, 'Edit offering').click();
  await select(page, 'Teacher', 'Sara Noor');
  await form.getByLabel('Capacity').fill('26');
  await button(page, 'Save changes').click();
  await expect(offering).toContainText('0 / 26');
  await page.reload();
  await expect(offering).toContainText('Sara Noor');
  await offering.getByRole('button').click();
  await button(page, 'Publish offering').click();
  await button(page, 'Publish offering').click();
  await expect(form.getByRole('alert')).toContainText('Schedule at least one class slot');
  await button(page, 'Cancel').click();
  await expect(offering).toContainText('Draft');
});

test('Admin sees exact term closure blockers and cannot advance during registration', async ({
  page,
}) => {
  await enter(page, 'terms');
  const form = modal(page);
  const term = page.getByRole('row').filter({ hasText: 'SPRING-2026' });
  await expect(term).toContainText('Active');
  await widths(page);
  await term.getByRole('button').click();
  await button(page, 'Close term').click();
  await button(page, 'Close term').click();
  await expect(form.getByRole('alert')).toContainText(
    /Missing published results: (?:BSCS \/ CS202 · A \(1\), )?BSEE \/ EE201 · A \(1\)/,
  );
  await button(page, 'Cancel').click();
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole('button', { name: 'Advance semesters' }).click();
  await select(page, 'Program', bscs);
  await select(page, 'From semester', '2');
  await expect(form).toContainText('semester 2 to semester 3');
  await button(page, 'Advance students').click();
  await expect(form.getByRole('alert')).toContainText('Registration is open');
});

test('offering filters survive reload; published capacity cannot fall below the roster', async ({
  page,
}) => {
  await enter(page, 'offerings');
  await expect(page.getByRole('table', { name: 'Offerings' })).toContainText('CS201');
  await widths(page);
  await page.getByLabel('Filter by term').selectOption({ label: 'SPRING-2026' });
  await page.getByLabel('Filter by program').selectOption({ label: 'BSCS' });
  await page.getByLabel('Filter by status').selectOption('PUBLISHED');
  await expect(page.getByText('2 offerings', { exact: true })).toBeVisible();
  await page.reload();
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(page.getByText('2 offerings', { exact: true })).toBeVisible();
  const row = page.getByRole('button', { name: 'Details for CS201 · A' });
  await row.click();
  await button(page, 'Edit capacity').click();
  const form = modal(page);
  await expect(form.getByRole('combobox')).toHaveCount(0);
  await form.getByLabel('Capacity').fill('8');
  await button(page, 'Save changes').click();
  await expect(form.getByRole('alert')).toContainText('roster of 9');
  await form.getByLabel('Capacity').fill('10');
  await button(page, 'Save changes').click();
  await expect(form).toHaveCount(0);
  await expect(row).toContainText('9 / 10 seats');
});
