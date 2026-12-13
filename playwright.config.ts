import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4589/infra-note/';
export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  use: { baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: 'pnpm preview --host 127.0.0.1 --port 4589 --ignore-lock',
    url: baseURL,
    reuseExistingServer: false,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 850 } } },
    {
      name: 'mobile',
      use: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true },
    },
  ],
});
