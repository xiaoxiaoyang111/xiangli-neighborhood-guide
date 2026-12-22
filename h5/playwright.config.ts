import { defineConfig } from '@playwright/test'

const port = Number(process.env.XIANGLI_H5_TEST_PORT || 5175)
const baseURL = 'http://127.0.0.1:' + port

export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 35_000,
  use: {
    baseURL,
    channel: process.env.XIANGLI_BROWSER_CHANNEL || undefined,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run dev -- --port ' + port,
    url: baseURL + '/',
    reuseExistingServer: true,
  },
})
