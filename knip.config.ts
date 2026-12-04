import { defineConfig } from 'knip/config'

export default defineConfig({
  treatConfigHintsAsErrors: true,
  workspaces: {
    'packages/console': {
      entry: ['src/server/development-context.dev.ts'],
      ignoreIssues: {
        'src/components/ui/**': ['exports', 'types']
      }
    }
  }
})
