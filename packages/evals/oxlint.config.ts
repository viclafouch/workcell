import { defineConfig } from 'oxlint'
import { workcellLint } from '@workcell/oxlint-config'

export default defineConfig({
  extends: [workcellLint],
  overrides: [
    {
      // Vitest Evals declares a suite and its tests with describeEval()
      files: ['src/**/*.test.ts'],
      plugins: ['vitest'],
      rules: {
        'vitest/require-hook': [
          'error',
          { allowedFunctionCalls: ['describeEval'] }
        ],
        'vitest/no-standalone-expect': [
          'error',
          { additionalTestBlockFunctions: ['describeEval'] }
        ]
      }
    }
  ]
})
