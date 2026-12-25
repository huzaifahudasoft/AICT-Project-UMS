import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3100';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

export default defineConfig({
  testDir: './tests/e2e',
  forbidOnly: !!process.env.CI,
  workers: 1, // Browser tests share a seeded database and mutate common fixtures.
  reporter: 'list',
  expect: { timeout: 12_000 },
  use: {
    baseURL,
    browserName: 'chromium',
    launchOptions: executablePath ? { executablePath } : {},
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node --import tsx --conditions=react-server tests/helpers/browserServer.ts',
    env: { APP_ORIGIN: baseURL },
    wait: { stdout: /Browser fixtures: (?<atlas_browser_dir>[^\r\n]+)[\s\S]*Ready in/ },
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    url: `${baseURL}/api/v1/health`,
    timeout: 120_000,
  },
});
