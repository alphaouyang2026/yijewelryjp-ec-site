import { defineConfig, devices } from '@playwright/test';

/** Milliseconds to pause after each step, for watching the browser (SLOW_MO=500 … --headed). */
const slowMo = Number(process.env.SLOW_MO ?? 0);

/**
 * Each test opens a shop of its own (support/shop.ts), so all of them can run
 * at once. Nothing is retried: a test that fails now and then is a defect,
 * in the test or in the shop.
 */
export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results',
  globalSetup: './support/global-setup.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  timeout: slowMo > 0 ? 180_000 : 30_000,
  // The thank-you page asks for the order's status every 3 seconds.
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['github'], ['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    launchOptions: { slowMo },
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    // A phone's screen and touch, for the tests of what customers do on one.
    { name: 'mobile', use: devices['Pixel 7'], grep: /@mobile/ },
  ],
});
