import { defineConfig } from '@playwright/test'

const origin = 'http://127.0.0.1:4173'

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: 4,
  use: { baseURL: origin, screenshot: 'only-on-failure' },
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: origin + '/IdleProject/',
    reuseExistingServer: true,
  },
})
