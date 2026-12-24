import { defineConfig } from '@playwright/test'
import { testEnv } from './tests/support/client'

const { url, anonKey } = testEnv()
const outDir = 'node_modules/.cache/chroniccare-test/dist'
const port = 4399

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'node_modules/.cache/chroniccare-test/results',
  globalSetup: './tests/support/seed.ts',
  workers: 1,
  timeout: 20_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: 'chrome', // the installed browser, so nothing is downloaded
    timezoneId: 'America/New_York', // far from Manila on purpose: the app must not use the viewer's zone
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--disable-gpu'] },
  },
  webServer: {
    // A real production build. These variables win over .env.local, so it can only reach the test database.
    command: `npx vite build --logLevel error --outDir ${outDir} --emptyOutDir && npx vite preview --host 127.0.0.1 --port ${port} --strictPort --outDir ${outDir}`,
    url: `http://127.0.0.1:${port}`,
    env: { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: anonKey },
    reuseExistingServer: false,
  },
})
