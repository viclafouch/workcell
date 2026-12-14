import { defineConfig, mergeConfig } from 'vitest/config'
import { workcellVitest } from './src/testing/vitest-config.ts'

const TEST_TIMEOUT_FOR_REAL_GIT_AND_POSTGRES_WORK_MS = 15_000

const POLL_SHARE_OF_THE_TEST_TIMEOUT = 0.8

export default mergeConfig(
  workcellVitest,
  defineConfig({
    test: {
      testTimeout: TEST_TIMEOUT_FOR_REAL_GIT_AND_POSTGRES_WORK_MS,
      expect: {
        poll: {
          timeout:
            TEST_TIMEOUT_FOR_REAL_GIT_AND_POSTGRES_WORK_MS *
            POLL_SHARE_OF_THE_TEST_TIMEOUT
        }
      },
      globalSetup: ['@workcell/core/postgres-global-setup']
    }
  })
)
