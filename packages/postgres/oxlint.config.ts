import { defineConfig } from 'oxlint'
import { workcellLint } from '@workcell/oxlint-config'

export default defineConfig({
  extends: [workcellLint],
  overrides: [
    {
      // The metadata store of TanStack sets the four parameters of setIf()
      files: ['src/metadata-store.ts'],
      rules: {
        'max-params': 'off'
      }
    },
    {
      // Vitest merges the context it provides through an interface alone
      files: ['src/testing/test-database.ts'],
      rules: {
        'typescript/consistent-type-definitions': 'off'
      }
    },
    {
      // These suites of TanStack declare their own tests
      files: ['src/**/*.test.ts'],
      plugins: ['vitest'],
      rules: {
        'vitest/require-hook': [
          'error',
          {
            allowedFunctionCalls: [
              'runPersistenceConformance',
              'runSandboxInstanceStoreConformance'
            ]
          }
        ]
      }
    }
  ]
})
