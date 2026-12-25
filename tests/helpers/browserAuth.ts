import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { z } from 'zod';

function access(login: string) {
  const dir = process.env.ATLAS_BROWSER_DIR;
  if (!dir) throw new Error('Missing isolated browser fixtures.');
  const file = readFileSync(join(dir, '.secrets/test-access.json'), 'utf8');
  const passwords = z.record(z.email(), z.string()).parse(JSON.parse(file));
  return z.string().parse(passwords[`${login}@example.test`]);
}

export async function signIn(page: Page, login: string, password = access(login), path = '/login') {
  await page.goto(path);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await page.getByLabel('Email or roll/employee ID').fill(`${login}@example.test`);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
