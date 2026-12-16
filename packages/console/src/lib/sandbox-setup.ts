import type { SandboxSetupRun, SandboxSetupStepState } from '@workcell/core'

export const SANDBOX_SETUP_PLUGIN = 'workcell/worker-sandbox-setup'

export type SetupStepLine = Pick<
  SandboxSetupStepState,
  'step' | 'commands' | 'label' | 'startedAt' | 'endedAt'
> & { status: 'done' | 'failed' | 'running' }

export type SetupRuns = {
  steps: SetupStepLine[]
  earlierRuns: SetupStepLine[][]
}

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

const matchIsSetupRun = (value: unknown): value is SandboxSetupRun => {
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

const stepLineOf = (step: SandboxSetupStepState): SetupStepLine => {
  return {
    step: step.step,
    commands: step.commands,
    ...(step.label === undefined ? {} : { label: step.label }),
    status: statusOf(step),
    startedAt: step.startedAt,
    endedAt: step.endedAt
  }
}

const stepLinesOf = (run: SandboxSetupRun) => {
  return run.steps.map(stepLineOf)
}

export const setupRunsOf = (setup: unknown): SetupRuns => {
  if (!matchIsSetupRun(setup)) {
    return { steps: [], earlierRuns: [] }
  }

  const earlierRuns =
    'earlierRuns' in setup && Array.isArray(setup.earlierRuns)
      ? setup.earlierRuns.filter(matchIsSetupRun)
      : []

  return {
    steps: stepLinesOf(setup),
    earlierRuns: earlierRuns.map(stepLinesOf).toReversed()
  }
}
