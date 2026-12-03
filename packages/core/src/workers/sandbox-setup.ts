import {
  createExtensionPoint,
  createPluginEvent,
  definePlugin
} from '@tanstack/ai-harness'
import type { SandboxSetupStep } from '@tanstack/ai-sandbox'
import { scrubSecrets } from '@tanstack/ai/byok'
import { AsyncRetryer } from '@tanstack/pacer'
import type { WorkerLogger } from './lifecycle.ts'
import { PREBUILD_LIMIT_MS } from './prebuilds.ts'

const SETUP_PLUGIN = 'workcell/worker-sandbox-setup'

const CREATE_LIMIT_MS = 300_000
const CLONE_LIMIT_MS = 600_000
const SETUP_LIMIT_MS = 1_800_000
const RESTORE_LIMIT_MS = 300_000
const BIND_LIMIT_MS = 60_000
const PREBUILD_WAIT_LIMIT_MS = PREBUILD_LIMIT_MS + BIND_LIMIT_MS

const ABANDON_AFTER_ABORT_MS = 10_000

const SETUP_ATTEMPTS = 2

export type WorkerSandboxStep =
  | { step: 'prebuild' }
  | SandboxSetupStep
  | { step: 'restore' }
  | { step: 'bind' }

export type SandboxStepName = WorkerSandboxStep['step']

export const SANDBOX_STEP_NAMES = [
  'prebuild',
  'create',
  'clone',
  'setup',
  'restore',
  'bind'
] as const satisfies readonly SandboxStepName[]

export type StepLimitsMs = Readonly<Partial<Record<SandboxStepName, number>>>

const DEFAULT_STEP_LIMITS_MS: Record<SandboxStepName, number> = {
  prebuild: PREBUILD_WAIT_LIMIT_MS,
  create: CREATE_LIMIT_MS,
  clone: CLONE_LIMIT_MS,
  setup: SETUP_LIMIT_MS,
  restore: RESTORE_LIMIT_MS,
  bind: BIND_LIMIT_MS
}

export type WorkerSandboxSetupEvent = WorkerSandboxStep | { step: 'done' }

export const WorkerSandboxSetup = createPluginEvent<WorkerSandboxSetupEvent>(
  'workcell/worker-sandbox:setup'
)

type EmitSetup = (event: WorkerSandboxSetupEvent) => void

export type StepLog = ReturnType<WorkerLogger['child']>

export type RunningStep = {
  step: WorkerSandboxStep
  startedAt: number
  timer: NodeJS.Timeout
}

type RunningSteps = Map<string, RunningStep>

export type SandboxSetupFailure = {
  step: SandboxStepName
  cause: string
  failedAt: number
}

export const SandboxSetupBlocked = createExtensionPoint<
  (failure: SandboxSetupFailure) => Promise<void>
>('workcell/sandbox-setup-blocked')

type EndBlockedSetup = (failure: SandboxSetupFailure) => Promise<void>

export type SetupSession = { emit: EmitSetup; endBlocked: EndBlockedSetup }

class StepPastItsLimitError extends Error {
  readonly step: WorkerSandboxStep

  constructor(step: WorkerSandboxStep, limitMs: number) {
    super(`The ${step.step} step went past its limit of ${limitMs} ms.`)
    this.name = 'StepPastItsLimitError'
    this.step = step
  }
}

type SetupFailures = Map<string, SandboxSetupFailure>

export function durationSince(startedAt: number) {
  return Math.round(performance.now() - startedAt)
}

type SetupStepsParams = {
  threadId: string
  runningSteps: RunningSteps
  setupFailures: SetupFailures
  stepLimitsMs: StepLimitsMs
  secretValues: readonly string[]
  controller: AbortController
  log: StepLog
  emitSetup: EmitSetup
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
  threadId,
  runningSteps,
  setupFailures,
  stepLimitsMs,
  secretValues,
  controller,
  log,
  emitSetup
}: SetupStepsParams) {
  let current: RunningStep | null = null

  const takeRunning = () => {
    const running = current
    current = null
    clearTimeout(running?.timer)

    if (running !== null && runningSteps.get(threadId) === running) {
      runningSteps.delete(threadId)
    }

    return running
  }

  const end = () => {
    const running = takeRunning()

    if (running !== null) {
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
    runningSteps.set(threadId, current)
    log.info({ ...step }, 'sandbox step started')
    emitSetup(step)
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
    setupFailures.set(threadId, {
      step: step.step,
      cause,
      failedAt: Date.now()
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

export type SetupAttempt = {
  steps: ReturnType<typeof setupSteps>
  signal: AbortSignal
}

export function createSetupTracking() {
  const runningSteps: RunningSteps = new Map()
  const setupFailures: SetupFailures = new Map()

  return {
    runningSteps,
    setupFailures,
    isInSetup: (threadId: string) => {
      return runningSteps.has(threadId)
    },
    setupFailureOf: (threadId: string) => {
      return setupFailures.get(threadId)
    }
  }
}

export async function untilStopped<Result>(
  attempt: Promise<Result>,
  signal: AbortSignal
) {
  const abandoned = Promise.withResolvers<never>()
  let timer: NodeJS.Timeout | null = null
  const abandon = () => {
    timer = setTimeout(() => {
      abandoned.reject(signal.reason)
    }, ABANDON_AFTER_ABORT_MS)
  }
  signal.addEventListener('abort', abandon, { once: true })

  try {
    const result = await Promise.race([attempt, abandoned.promise])
    signal.throwIfAborted()

    return result
  } finally {
    signal.removeEventListener('abort', abandon)
    clearTimeout(timer ?? undefined)
  }
}

type OpenWithRetryParams<Opened> = {
  openOnce: () => Promise<Opened>
  signal: AbortSignal
  log: StepLog
  endBlocked: () => Promise<void>
}

export async function openWithRetry<Opened>({
  openOnce,
  signal,
  log,
  endBlocked
}: OpenWithRetryParams<Opened>) {
  const retryer = new AsyncRetryer(openOnce, {
    maxAttempts: () => {
      return signal.aborted ? 1 : SETUP_ATTEMPTS
    },
    baseWait: 0,
    onRetry: () => {
      log.warn({}, 'sandbox setup runs again on a fresh sandbox')
    }
  })

  try {
    const opened = await retryer.execute()

    if (opened === undefined) {
      throw new Error('The sandbox setup ended with no sandbox.')
    }

    return opened
  } catch (error) {
    if (!signal.aborted) {
      await endBlocked()
    }

    throw error
  }
}

export function setupPlugin(sessions: Map<string, SetupSession>) {
  return definePlugin({
    name: SETUP_PLUGIN,
    setup: async (setupContext) => {
      const { threadId } = setupContext.session
      const session: SetupSession = {
        emit: (event) => {
          setupContext.emit(WorkerSandboxSetup, event)
        },
        endBlocked: async (failure) => {
          await Promise.all(
            setupContext.collect(SandboxSetupBlocked).map((endBlocked) => {
              return endBlocked(failure)
            })
          )
        }
      }
      await setupContext.resources.acquire(
        () => {
          sessions.set(threadId, session)
        },
        () => {
          if (sessions.get(threadId) === session) {
            sessions.delete(threadId)
          }
        }
      )

      return {}
    }
  })
}
