import { defineConfig } from '@playwright/test'

// No Vite webServer, browser substitution, mock preload or retries.
export default defineConfig({
  testDir: './tests/native',
  testMatch: '**/*.spec.cjs',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  outputDir: 'test-results-native',
  reporter: [['list'], ['html', { outputFolder: 'playwright-native-report', open: 'never' }]],
})
