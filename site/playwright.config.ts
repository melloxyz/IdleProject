import { defineConfig } from '@playwright/test'

const port = Number(process.env.IDLEPROJECT_SITE_TEST_PORT ?? 4173)
const origin = 'http://127.0.0.1:' + port

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: 4,
  use: { baseURL: origin, screenshot: 'only-on-failure' },
  webServer: {
    command: 'npm run preview -- --port ' + port + ' --strictPort',
    url: origin + '/IdleProject/',
    reuseExistingServer: true,
  },
})
