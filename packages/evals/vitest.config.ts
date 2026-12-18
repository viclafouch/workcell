import { defineConfig, mergeConfig } from 'vitest/config'
import { workcellVitest } from '@workcell/vitest-config'

export default mergeConfig(
  workcellVitest,
  defineConfig({
    test: { globalSetup: ['@workcell/postgres/global-setup'] }
  })
)
