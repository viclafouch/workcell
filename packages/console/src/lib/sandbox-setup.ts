import type { SandboxSetupState, SandboxSetupStepState } from '@workcell/core'

export const SANDBOX_SETUP_PLUGIN = 'workcell/worker-sandbox-setup'

export type SetupStepLine = Pick<
  SandboxSetupStepState,
  'step' | 'commands' | 'startedAt' | 'endedAt'
> & { status: 'done' | 'failed' | 'running' }

const matchIsSetupStep = (value: unknown): value is SandboxSetupStepState => {
  return (
    typeof value === 'object' &&
    value !== null &&
    'step' in value &&
    typeof value.step === 'string' &&
    'startedAt' in value &&
    typeof value.startedAt === 'number'
  )
}

const matchIsSandboxSetup = (value: unknown): value is SandboxSetupState => {
  return (
    typeof value === 'object' &&
    value !== null &&
    'steps' in value &&
    Array.isArray(value.steps) &&
    value.steps.every(matchIsSetupStep)
  )
}

const statusOf = ({ endedAt, failed }: SandboxSetupStepState) => {
  if (endedAt === undefined) {
    return 'running'
  }

  return failed === true ? 'failed' : 'done'
}

export const setupStepsOf = (setup: unknown): SetupStepLine[] => {
  if (!matchIsSandboxSetup(setup)) {
    return []
  }

  return setup.steps.map((step) => {
    return {
      step: step.step,
      commands: step.commands,
      status: statusOf(step),
      startedAt: step.startedAt,
      endedAt: step.endedAt
    }
  })
}
