import { defineConfig, type OxlintOverride } from 'oxlint'
import { workcellLint } from '@workcell/oxlint-config'

const FOUR_ARGUMENT_SET_IF_OF_TANSTACK_METADATA_STORE = {
  files: ['src/metadata-store.ts'],
  rules: {
    'max-params': 'off'
  }
} satisfies OxlintOverride

const VITEST_PROVIDED_CONTEXT_MERGES_ONLY_AS_AN_INTERFACE = {
  files: ['src/testing/test-database.ts'],
  rules: {
    '@typescript-eslint/consistent-type-definitions': 'off'
  }
} satisfies OxlintOverride

const TANSTACK_CONFORMANCE_SUITES_THAT_DECLARE_THEIR_OWN_TESTS = {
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
} satisfies OxlintOverride

export default defineConfig({
  extends: [workcellLint],
  overrides: [
    FOUR_ARGUMENT_SET_IF_OF_TANSTACK_METADATA_STORE,
    VITEST_PROVIDED_CONTEXT_MERGES_ONLY_AS_AN_INTERFACE,
    TANSTACK_CONFORMANCE_SUITES_THAT_DECLARE_THEIR_OWN_TESTS
  ]
})
