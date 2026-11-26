import { resolve } from 'node:path'

import { defineConfig, devices } from '@playwright/test'

// E2E: the real API (memory repository) behind the Vite dev server's /api proxy.
// E2E_PYTHON points at the interpreter that has the API installed (CI: python).
// A path (not a bare command) is made absolute, since the server runs from ../api.
const pythonSetting = process.env.E2E_PYTHON ?? 'python'
const python = /[\\/]/.test(pythonSetting) ? `"${resolve(pythonSetting)}"` : pythonSetting

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'line' : 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    ...devices['Pixel 7'],
  },
  webServer: [
    {
      command: `${python} -m uvicorn app.main:app --host 127.0.0.1 --port 8000`,
      cwd: '../api',
      url: 'http://127.0.0.1:8000/health',
      env: { REPOSITORY: 'memory', ENVIRONMENT: 'test' },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'npx vite --port 5173 --strictPort',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
})
