import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests of the production build: `pnpm build`, then `pnpm test:browser`.
 *
 * They use the Google Chrome that is already installed, as GitHub's runners have
 * it. To use another Chromium, set BROWSER_PATH to its program file.
 */
const executablePath = process.env.BROWSER_PATH;
const server = (port: number, providers: 'answer' | 'refuse') => ({
  // The option quietens Node, which guesses that the shared .ts fixture is a module.
  command: 'node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/browser/server.mjs',
  env: { PORT: String(port), PROVIDERS: providers },
  url: `http://127.0.0.1:${port}/api/health`,
  timeout: 60_000,
  // Time to delete its copy of the app.
  gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 2_000 },
});

export default defineConfig({
  testDir: 'tests/browser',
  testMatch: '*.browser.ts',
  outputDir: 'test-results',
  forbidOnly: Boolean(process.env.CI),
  // No retries: a test that passes the second time hides a fault or is one.
  retries: 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:3601',
    trace: 'retain-on-failure',
    ...(executablePath ? { launchOptions: { executablePath } } : { channel: 'chrome' }),
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 800 } } },
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 360, height: 740 } } },
  ],
  webServer: [server(3601, 'answer'), server(3602, 'refuse')],
});
