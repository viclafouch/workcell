import { defineConfig, mergeConfig } from 'vitest/config'
import { workcellVitest } from '@workcell/vitest-config'

export default mergeConfig(
  workcellVitest,
  defineConfig({
    test: { include: ['scripts/**/*.test.ts'] }
  })
)
