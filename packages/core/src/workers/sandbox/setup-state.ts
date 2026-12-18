import { z } from 'zod'
import { SANDBOX_STEP_NAMES } from './step-names.ts'

export const SANDBOX_SETUP_PLUGIN = 'workcell/worker-sandbox-setup'

const USUAL_SHARE_OF_STEP_LIMIT = 0.5

const setupFailureSchema = z.object({
  step: z.enum(SANDBOX_STEP_NAMES),
  cause: z.string(),
  failedAt: z.number()
})

export type SandboxSetupFailure = z.infer<typeof setupFailureSchema>

const setupStepSchema = z.object({
  step: z.enum(SANDBOX_STEP_NAMES),
  commands: z.array(z.string()).optional(),
  label: z.string().optional(),
  startedAt: z.number(),
  limitMs: z.number(),
  endedAt: z.number().optional(),
  failed: z.boolean().optional()
})

const setupRunSchema = z.object({
  steps: z.array(setupStepSchema),
  endedAt: z.number().optional(),
  failure: setupFailureSchema.optional()
})

const sandboxSetupSchema = setupRunSchema.extend({
  earlierRuns: z.array(setupRunSchema).optional()
})

const EARLIER_RUNS_KEPT = 5

export type SandboxSetupStepState = z.infer<typeof setupStepSchema>

export type SandboxSetupRun = z.infer<typeof setupRunSchema>

export type SandboxSetupState = z.infer<typeof sandboxSetupSchema>

export const NO_SETUP: SandboxSetupState = { steps: [] }

export function sandboxSetupOf(
  plugins: Record<string, unknown>
): SandboxSetupState | undefined {
  const parsed = sandboxSetupSchema.safeParse(plugins[SANDBOX_SETUP_PLUGIN])

  return parsed.success ? parsed.data : undefined
}

export function runningSetupStepOf(setup: SandboxSetupState | undefined) {
  const steps =
    setup === undefined || setup.endedAt !== undefined ? [] : setup.steps

  return steps.findLast(({ endedAt }) => {
    return endedAt === undefined
  })
}

export function isPastItsUsualLength(
  { startedAt, limitMs }: SandboxSetupStepState,
  now: number
) {
  return now - startedAt > limitMs * USUAL_SHARE_OF_STEP_LIMIT
}

export type SetupChange = (setup: SandboxSetupState) => SandboxSetupState

export type RecordSetup = (change: SetupChange) => Promise<SandboxSetupState>

function closeRunningSteps(
  steps: readonly SandboxSetupStepState[],
  endedAt: number,
  { failed }: { failed: boolean }
) {
  return steps.map((step) => {
    return step.endedAt === undefined
      ? { ...step, endedAt, ...(failed ? { failed } : {}) }
      : step
  })
}

export function withStepStarted(
  { earlierRuns = [], ...run }: SandboxSetupState,
  started: SandboxSetupStepState
): SandboxSetupState {
  if (run.endedAt === undefined) {
    return {
      steps: [
        ...closeRunningSteps(run.steps, started.startedAt, { failed: true }),
        started
      ],
      ...(earlierRuns.length > 0 && { earlierRuns })
    }
  }

  return {
    steps: [started],
    earlierRuns: [...earlierRuns, run].slice(-EARLIER_RUNS_KEPT)
  }
}

export function withStepEnded(setup: SandboxSetupState, endedAt: number) {
  return {
    ...setup,
    steps: closeRunningSteps(setup.steps, endedAt, { failed: false })
  }
}

export function withStepFailed(
  setup: SandboxSetupState,
  failure: SandboxSetupFailure
): SandboxSetupState {
  return {
    ...setup,
    steps: closeRunningSteps(setup.steps, failure.failedAt, { failed: true }),
    failure
  }
}

function withSetupEnded(
  setup: SandboxSetupState,
  endedAt: number
): SandboxSetupState {
  return {
    ...setup,
    steps: closeRunningSteps(setup.steps, endedAt, { failed: true }),
    endedAt
  }
}

export function endedSetup(endedAt: number): SetupChange {
  return (setup) => {
    return withSetupEnded(setup, endedAt)
  }
}
