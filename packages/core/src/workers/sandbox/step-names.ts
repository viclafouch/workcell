import type { SandboxSetupStep } from '@tanstack/ai-sandbox'

export type SetupLabels = Readonly<Record<string, string>>

export type WorkerSandboxStep =
  | { step: 'prebuild' }
  | (SandboxSetupStep & { label?: string })
  | { step: 'restore' }
  | { step: 'bind' }

export function labelledStep(
  step: SandboxSetupStep,
  labels: SetupLabels = {}
): WorkerSandboxStep {
  const [command, ...others] = 'commands' in step ? step.commands : []
  const label =
    command === undefined || others.length > 0 ? undefined : labels[command]

  return label === undefined ? step : { ...step, label }
}

export type SandboxStepName = WorkerSandboxStep['step']

export const SANDBOX_STEP_NAMES = [
  'prebuild',
  'create',
  'clone',
  'setup',
  'restore',
  'bind'
] as const satisfies readonly SandboxStepName[]
