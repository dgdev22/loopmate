import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testIgnore: ['**/regression/**', '**/media/**', '**/native/**'],
  /* Test timeout settings (Electron app may start slowly) */
  timeout: 30 * 1000,
  expect: {
    timeout: 5000,
  },
  /* Whether to run tests in parallel */
  fullyParallel: false,
  /* A flaky test must fail the release gate rather than pass on retry. */
  retries: 0,
  /* Number of workers to use in CI */
  workers: process.env.CI ? 1 : 1,
  /* Reporter settings */
  reporter: [['list'], ['html', { open: 'never' }]],
  /* Shared settings */
  use: {
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    },
    /* Default timeout */
    actionTimeout: 0,
    /* Take screenshots */
    screenshot: 'only-on-failure',
    // Video recording needs Playwright's separate FFmpeg download, even with system Chrome.
    video: process.env.PLAYWRIGHT_RECORD_VIDEO === '1' ? 'retain-on-failure' : 'off',
    // Keep diagnostics for the first local failure, where retries are disabled.
    trace: 'retain-on-failure',
  },

  /* Test project settings */
  projects: [
    {
      name: 'electron',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 720 },
        // Electron app URL (development mode)
        baseURL: 'http://localhost:5173',
      },
    },
  ],

  /* Web server settings - run in development mode */
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    // Deterministic E2E env: ensure NODE_ENV/VITE_E2E below are applied.
    // Opt-in reuse via PW_REUSE_EXISTING_SERVER=1 if you really want it locally.
    reuseExistingServer: !!process.env.PW_REUSE_EXISTING_SERVER && !process.env.CI,
    timeout: 120 * 1000,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      VITE_E2E: '1'
    },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});

