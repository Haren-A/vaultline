import { defineConfig, devices } from '@playwright/test';
import { apiURL, baseURL, CLIENT_DIR, external, production, SERVER_DIR, serverEnv } from './stack';

const api = serverEnv();

export default defineConfig({
  testDir: './tests',
  // The flows share one database and run in order, like a scripted session.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 8_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  globalSetup: './global-setup.ts',
  use: {
    baseURL,
    trace: 'off',
    screenshot: 'only-on-failure',
    acceptDownloads: true,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: ['**/rehearse.spec.ts', '**/screenshots.spec.ts'],
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
      testIgnore: ['**/rehearse.spec.ts', '**/screenshots.spec.ts'],
    },
    {
      name: 'screenshots',
      use: { ...devices['Desktop Chrome'] },
      testMatch: '**/screenshots.spec.ts',
    },
    {
      // E13 / demo:rehearse: the Section 9 playbook in separate browser windows.
      name: 'rehearse',
      use: { ...devices['Desktop Chrome'], launchOptions: { slowMo: process.env.CI ? 0 : 250 } },
      testMatch: '**/rehearse.spec.ts',
      timeout: 10 * 60_000,
    },
  ],
  webServer: external
    ? undefined
    : [
        {
          command: production ? 'npm run build && node dist/server.js' : 'npx tsx src/server.ts',
          cwd: SERVER_DIR,
          url: `${apiURL}/api/health`,
          env: api,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          stdout: 'ignore',
          stderr: 'pipe',
        },
        {
          command: production ? 'npm run build && npx vite preview' : 'npx vite',
          cwd: CLIENT_DIR,
          url: baseURL,
          env: { API_PROXY_TARGET: apiURL, CLIENT_PORT: new URL(baseURL).port },
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
          stdout: 'ignore',
          stderr: 'pipe',
        },
      ],
});
