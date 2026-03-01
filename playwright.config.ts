import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:8000',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run build && node server.js',
    url: 'http://127.0.0.1:8000',
    timeout: 120_000,
    reuseExistingServer: true,
    env: {
      SKI_LEVEL_SECONDS: '6',
      SKI_UPGRADE_SECONDS: '6',
      SKI_LEVEL_COUNT: '3',
    },
  },
});
