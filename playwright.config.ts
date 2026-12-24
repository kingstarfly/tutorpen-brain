import { defineConfig, devices } from '@playwright/test';

// Runs against a local Convex backend (no account, no partner keys), so the
// suite proves the zero-key Judge Demo path. Set TUTORPEN_TEST_URL to test a
// deployed site instead.
const live = process.env.TUTORPEN_TEST_URL;
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: live ?? 'http://127.0.0.1:5173',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: live
    ? undefined
    : [
        {
          // Push functions once before serving, so no test meets an empty backend.
          command:
            'CONVEX_AGENT_MODE=anonymous npx convex dev --once && CONVEX_AGENT_MODE=anonymous npx convex dev --tail-logs disable',
          url: 'http://127.0.0.1:3210/version',
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
        },
        {
          env: { VITE_CONVEX_URL: 'http://127.0.0.1:3210' },
          command: 'pnpm exec vite --host 127.0.0.1 --port 5173 --strictPort',
          url: 'http://127.0.0.1:5173',
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      ],
  projects: [
    {
      name: 'desktop-1440x900',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'mobile-320x568',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 320, height: 568 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
