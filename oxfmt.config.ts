import { defineConfig } from 'oxfmt'
import { oxfmtConfig } from '@viclafouch/oxc-config/formatting'

export default defineConfig({
  ...oxfmtConfig,
  ignorePatterns: [
    ...oxfmtConfig.ignorePatterns,
    // Written by TanStack Router
    '**/routeTree.gen.ts',
    // Vitest writes this snapshot, and compares it to the character
    '**/mcp-surface.json',
    // Written by the cn plugin of the console
    '**/cn-tables.ts'
  ]
})
