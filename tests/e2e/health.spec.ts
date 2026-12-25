import { expect, test } from '@playwright/test';

const endpoint = '/api/v1/health';

test('Next.js serves the public probe over HTTP', async ({ request }) => {
  const response = await request.get(endpoint, { headers: { 'X-Request-Id': 'browser-check' } });
  expect(response.status()).toBe(200);
  expect(response.headers()['x-request-id']).toBe('browser-check');
  expect(await response.json()).toEqual({
    data: { status: 'ok', service: 'campus-atlas' },
    meta: { requestId: 'browser-check' },
  });
});

test('the status page shows the live request ID and refreshes it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'API is online' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View JSON' })).toHaveAttribute('href', endpoint);
  const requestId = page.getByRole('definition').last();
  const initialId = await requestId.innerText();
  expect(initialId).toMatch(/^[0-9a-f-]{36}$/);

  const next = page.waitForResponse(`**${endpoint}`);
  await page.getByRole('button', { name: 'Refresh' }).click();
  const nextId = (await next).headers()['x-request-id'];
  expect(nextId).toBeTruthy();
  expect(nextId).not.toBe(initialId);
  await expect(requestId).toHaveText(String(nextId));
});

test('theme preference survives reload without horizontal overflow', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'API is online' })).toBeVisible();
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('heading', { name: 'API is online' })).toBeVisible();
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  }
  await page.getByRole('button', { name: 'Light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
