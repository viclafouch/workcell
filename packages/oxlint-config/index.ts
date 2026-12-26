import { defineConfig } from 'oxlint'
import {
  createNodeFilesOverride,
  imports,
  turbo,
  typescript,
  vitest,
  vitestSharedGraph
} from '@viclafouch/oxc-config'

export const workcellLint = defineConfig({
  extends: [typescript, turbo, vitest, vitestSharedGraph, imports],
  overrides: [createNodeFilesOverride(['**/*.{ts,tsx}'])]
})
