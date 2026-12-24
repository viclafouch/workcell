import { defineConfig } from 'oxlint'
import {
  createNodeFilesOverride,
  imports,
  turbo,
  typescript,
  vitest,
  vitestSharedGraph
} from '@viclafouch/oxc-config'

const MOST_LINES_OF_A_MODULE = 400

const MOST_LINES_OF_A_TEST = 700

export const workcellLint = defineConfig({
  extends: [typescript, turbo, vitest, vitestSharedGraph, imports],
  rules: {
    'max-lines': ['error', { max: MOST_LINES_OF_A_MODULE }]
  },
  overrides: [
    createNodeFilesOverride(['**/*.{ts,tsx}']),
    {
      files: ['**/__tests__/**', 'e2e/**'],
      rules: {
        'max-lines': ['error', { max: MOST_LINES_OF_A_TEST }]
      }
    }
  ]
})
