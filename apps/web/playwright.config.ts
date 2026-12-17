import { defineConfig, devices } from '@playwright/test';

const isCi = Boolean(process.env.CI);
const webUrl = process.env.E2E_WEB_URL ?? 'http://localhost:3000';
const apiUrl = process.env.E2E_API_URL ?? 'http://localhost:4000';

/**
 * End-to-end tests run against the real web app and the real API, database
 * and Redis (start them first with `pnpm db:up`, then `db:migrate` and `db:seed`).
 *
 * The API is started by e2e/run-api.mjs so the test can read sign-in codes from
 * its log. Stop any `pnpm dev` that is already running before you start the
 * tests, otherwise the ports are taken.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: isCi ? 1 : 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: isCi ? [['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: webUrl,
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node e2e/run-api.mjs',
      url: `${apiUrl}/api/v1/health`,
      timeout: 120_000,
      // Never reuse a running API: only the one started here writes the log
      // that the tests read sign-in codes from.
      reuseExistingServer: false,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: 'pnpm dev',
      url: webUrl,
      timeout: 180_000,
      reuseExistingServer: !isCi,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
