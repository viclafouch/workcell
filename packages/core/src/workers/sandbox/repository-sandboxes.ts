import type { SandboxDefinition, SandboxProvider } from '@tanstack/ai-sandbox'
import type { ListSandboxes } from '#/sandbox/library-sandbox.ts'
import type { Prebuild } from './prebuilds.ts'
import type { StepLimitsMs } from './setup-steps.ts'
import type { SetupLabels } from './step-names.ts'

export type ListedSandboxProvider = Pick<SandboxProvider, 'destroy'> & {
  list: ListSandboxes
  prune?: () => Promise<void>
}

export type RepositorySandbox = {
  sandbox: SandboxDefinition
  stepLimitsMs?: StepLimitsMs
  setupLabels?: SetupLabels
  prebuild?: Prebuild
}

export type RepositorySandboxes = Readonly<Record<string, RepositorySandbox>>
