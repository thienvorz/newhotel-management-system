import { defineConfig, devices } from '@playwright/test'

/** Needs the stack of e2e/docker-compose.yml, seeded with "npm run seed". See README. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  forbidOnly: !!process.env.CI,
  retries: 0, // a test that passes on the second try hides a race, and races are what these tests look for
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_URL ?? 'http://127.0.0.1:15173',
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'], grepInvert: /@mobile/ },
    { name: 'mobile', use: devices['Pixel 7'], grep: /@mobile|@both/ },
  ],
})
