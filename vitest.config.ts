import path from 'node:path'
import { defineConfig } from 'vitest/config'

const alias = { '@': path.resolve(import.meta.dirname, './src') }

export default defineConfig({
  test: {
    projects: [
      {
        // Pure logic. No network: the address below is only there because the client needs one.
        resolve: { alias },
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts', 'tests/workflows/**/*.test.ts'],
          env: { VITE_SUPABASE_URL: 'http://127.0.0.1:1', VITE_SUPABASE_ANON_KEY: 'unit-tests' },
        },
      },
      {
        // Needs the test database (npm run test:stack).
        resolve: { alias },
        test: {
          name: 'db',
          include: ['tests/db/**/*.test.ts'],
          globalSetup: ['tests/support/seed.ts'],
          fileParallelism: false,
          testTimeout: 15_000,
        },
      },
    ],
  },
})
