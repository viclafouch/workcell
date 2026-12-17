import { defineConfig, mergeConfig } from 'vitest/config'
import { workcellVitest } from '@workcell/core/vitest-config'

const CONFORMANCE_RUN_TIMEOUT_MS = 300_000

export default mergeConfig(
  workcellVitest,
  defineConfig({
    test: {
      globalSetup: ['@workcell/core/postgres-global-setup'],
      projects: [
        { test: { name: 'default' } },
        {
          test: {
            name: 'conformance',
            include: ['src/**/*.conformance.ts'],
            exclude: ['src/**/*.test.ts'],
            testTimeout: CONFORMANCE_RUN_TIMEOUT_MS
          }
        }
      ]
    }
  })
)
