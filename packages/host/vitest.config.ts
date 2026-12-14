import { defineConfig, mergeConfig } from 'vitest/config'
import { workcellVitest } from '@workcell/core/vitest-config'

export default mergeConfig(
  workcellVitest,
  defineConfig({
    test: { globalSetup: ['@workcell/core/postgres-global-setup'] }
  })
)
