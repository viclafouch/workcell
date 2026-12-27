import { defineConfig, devices } from '@playwright/test'

const E2E_PORT = 7419

const E2E_URL = `http://localhost:${E2E_PORT}`

const MCP_APP_HOST_PORT = 7420

const MCP_APP_HOST_URL = `http://localhost:${MCP_APP_HOST_PORT}`

const IS_CI = Boolean(process.env.CI)

const LIVE_TURN_SPEC = /worker-panel\.spec\.ts/u

export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e/.results',
  timeout: 30_000,
  forbidOnly: IS_CI,
  reporter: IS_CI ? [['list'], ['github']] : [['failures']],
  use: {
    baseURL: E2E_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    reducedMotion: 'reduce'
  },
  webServer: [
    {
      command: `pnpm exec vite dev --port ${E2E_PORT} --bypass-lock`,
      url: E2E_URL,
      reuseExistingServer: false,
      timeout: 120_000
    },
    {
      command: `pnpm exec vite build --config mcp-app/vite.config.ts && pnpm exec vite e2e/mcp-app-host --port ${MCP_APP_HOST_PORT} --strictPort`,
      url: MCP_APP_HOST_URL,
      reuseExistingServer: false,
      timeout: 120_000
    }
  ],
  projects: [
    {
      name: 'live-turn',
      testMatch: LIVE_TURN_SPEC,
      use: { ...devices['Desktop Chrome'] }
    },
    {
      name: 'chromium',
      testMatch: /.*\.spec\.ts/u,
      testIgnore: [/.*\.mobile\.spec\.ts/u, LIVE_TURN_SPEC],
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['live-turn']
    },
    {
      name: 'mobile-safari',
      testMatch: /.*\.mobile\.spec\.ts/u,
      use: { ...devices['iPhone 15'] },
      dependencies: ['live-turn']
    }
  ]
})
