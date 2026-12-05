import { defineConfig, devices } from '@playwright/test';

// Screens are checked at desktop and phone width against the dev server; model APIs are mocked per test.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:5173/synapse/', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: { command: 'pnpm exec vite --port 5173 --strictPort', url: 'http://localhost:5173/synapse/', reuseExistingServer: !process.env.CI },
});
