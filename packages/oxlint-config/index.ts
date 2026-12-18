import { defineConfig } from 'oxlint'
import { imports, turbo, typescript, vitest } from '@viclafouch/oxc-config'

const SHARED_MODULE_GRAPH_MESSAGE =
  'The tests share one module graph (isolate: false). A module mock leaks across files. Pass the dependency in, or put a local server in front of the network.'

const [UNUSED_VARS_LEVEL, UNUSED_VARS_OPTIONS] =
  typescript.rules['no-unused-vars']

const MOST_LINES_OF_A_MODULE = 400

const MOST_LINES_OF_A_TEST = 700

export const workcellLint = defineConfig({
  extends: [typescript, turbo, vitest, imports],
  options: {
    typeAware: true,
    reportUnusedDisableDirectives: 'error',
    maxWarnings: 0
  },
  ignorePatterns: ['node_modules/**', 'dist/**'],
  rules: {
    'max-lines': ['error', { max: MOST_LINES_OF_A_MODULE }],
    'no-unused-vars': [
      UNUSED_VARS_LEVEL,
      { ...UNUSED_VARS_OPTIONS, ignoreUsingDeclarations: true }
    ],
    'import/extensions': [
      'error',
      'always',
      { ignorePackages: true, checkTypeImports: true }
    ],
    'vitest/no-restricted-vi-methods': [
      'error',
      {
        mock: SHARED_MODULE_GRAPH_MESSAGE,
        doMock: SHARED_MODULE_GRAPH_MESSAGE
      }
    ]
  },
  overrides: [
    {
      files: ['**/__tests__/**', 'e2e/**'],
      rules: {
        'max-lines': ['error', { max: MOST_LINES_OF_A_TEST }]
      }
    }
  ]
})
