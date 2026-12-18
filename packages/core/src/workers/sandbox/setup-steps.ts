import { scrubSecrets } from '@tanstack/ai/byok'
import type { WorkerLogger } from '#/workers/named-worker.ts'
import { PREBUILD_LIMIT_MS } from './prebuilds.ts'
import {
  withStepEnded,
  withStepFailed,
  withStepStarted,
  type RecordSetup
} from './setup-state.ts'
import type { SandboxStepName, WorkerSandboxStep } from './step-names.ts'

const CREATE_LIMIT_MS = 300_000

const CLONE_LIMIT_MS = 600_000

const SETUP_LIMIT_MS = 1_800_000

const RESTORE_LIMIT_MS = 300_000

const BIND_LIMIT_MS = 60_000

const PREBUILD_WAIT_LIMIT_MS = PREBUILD_LIMIT_MS + BIND_LIMIT_MS

export type StepLimitsMs = Readonly<Partial<Record<SandboxStepName, number>>>

const DEFAULT_STEP_LIMITS_MS: Record<SandboxStepName, number> = {
  prebuild: PREBUILD_WAIT_LIMIT_MS,
  create: CREATE_LIMIT_MS,
  clone: CLONE_LIMIT_MS,
  setup: SETUP_LIMIT_MS,
  restore: RESTORE_LIMIT_MS,
  bind: BIND_LIMIT_MS
}

export type StepLog = ReturnType<WorkerLogger['child']>

type RunningStep = {
  step: WorkerSandboxStep
  startedAt: number
  timer: NodeJS.Timeout
}

class StepPastItsLimitError extends Error {
  readonly step: WorkerSandboxStep

  constructor(step: WorkerSandboxStep, limitMs: number) {
    super(`The ${step.step} step went past its limit of ${limitMs} ms.`)
    this.name = 'StepPastItsLimitError'
    this.step = step
  }
}

function durationSince(startedAt: number) {
  return Math.round(performance.now() - startedAt)
}

type SetupStepsParams = {
  stepLimitsMs: StepLimitsMs
  secretValues: readonly string[]
  controller: AbortController
  log: StepLog
  record: RecordSetup
}

function causeOf(error: unknown) {
  if (!(error instanceof Error)) {
    return String(error)
  }

  return typeof error.cause === 'string' && error.cause !== ''
    ? `${error.message}\n${error.cause}`
    : error.message
}

function limitCauseOf(limit: StepPastItsLimitError, error: unknown) {
  return error === limit ? limit.message : `${limit.message} ${causeOf(error)}`
}

export function setupSteps({
  stepLimitsMs,
  secretValues,
  controller,
  log,
  record
}: SetupStepsParams) {
  let current: RunningStep | null = null

  const takeRunning = () => {
    const running = current
    current = null
    clearTimeout(running?.timer)

    return running
  }

  const end = () => {
    const running = takeRunning()

    if (running !== null) {
      const endedAt = Date.now()
      void record((setup) => {
        return withStepEnded(setup, endedAt)
      })
      log.info(
        { ...running.step, durationMs: durationSince(running.startedAt) },
        'sandbox step ended'
      )
    }
  }

  const start = (step: WorkerSandboxStep) => {
    if (controller.signal.aborted) {
      return
    }

    end()
    const limitMs = stepLimitsMs[step.step] ?? DEFAULT_STEP_LIMITS_MS[step.step]
    const timer = setTimeout(() => {
      controller.abort(new StepPastItsLimitError(step, limitMs))
    }, limitMs)
    current = { step, startedAt: performance.now(), timer }
    const started = { ...step, startedAt: Date.now(), limitMs }
    void record((setup) => {
      return withStepStarted(setup, started)
    })
    log.info({ ...step }, 'sandbox step started')
  }

  const fail = (error: unknown) => {
    const running = takeRunning()
    const reason: unknown = controller.signal.reason
    const limit = reason instanceof StepPastItsLimitError ? reason : undefined
    const step = limit?.step ?? running?.step

    if (step === undefined) {
      return
    }

    const cause = scrubSecrets(
      limit === undefined ? causeOf(error) : limitCauseOf(limit, error),
      secretValues
    )
    const failure = { step: step.step, cause, failedAt: Date.now() }
    void record((setup) => {
      return withStepFailed(setup, failure)
    })
    log.error(
      {
        ...step,
        ...(running === null
          ? {}
          : { durationMs: durationSince(running.startedAt) }),
        cause
      },
      'sandbox step failed'
    )
  }

  return { start, end, fail }
}
