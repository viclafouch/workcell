import { defineConfig, type OxlintOverride } from 'oxlint'
import { workcellLint } from '@workcell/oxlint-config'

const REFLECT_POLYFILL_THAT_THE_CERTIFICATE_LIBRARY_NEEDS = {
  files: ['src/certificates.ts'],
  rules: {
    'import/no-unassigned-import': ['error', { allow: ['reflect-metadata'] }]
  }
} satisfies OxlintOverride

export default defineConfig({
  extends: [workcellLint],
  overrides: [REFLECT_POLYFILL_THAT_THE_CERTIFICATE_LIBRARY_NEEDS]
})
