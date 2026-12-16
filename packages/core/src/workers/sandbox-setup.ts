import { addAbortListener } from 'node:events'
import { z } from 'zod'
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

const SANDBOX_SETUP_PLUGIN = 'workcell/worker-sandbox-setup'

const CREATE_LIMIT_MS = 300_000
const CLONE_LIMIT_MS = 600_000
const SETUP_LIMIT_MS = 1_800_000
const RESTORE_LIMIT_MS = 300_000
const BIND_LIMIT_MS = 60_000
const PREBUILD_WAIT_LIMIT_MS = PREBUILD_LIMIT_MS + BIND_LIMIT_MS

const ABANDON_AFTER_ABORT_MS = 10_000

const SETUP_ATTEMPTS = 2

const USUAL_SHARE_OF_STEP_LIMIT = 0.5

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

type SandboxStepName = WorkerSandboxStep['step']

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

const NO_SETUP: SandboxSetupState = { steps: [] }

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

export const WorkerSandboxSetup = createPluginEvent<SandboxSetupState>(
  'workcell/worker-sandbox:setup'
)

type SetupChange = (setup: SandboxSetupState) => SandboxSetupState

type RecordSetup = (change: SetupChange) => Promise<SandboxSetupState>

export type StepLog = ReturnType<WorkerLogger['child']>

type RunningStep = {
  step: WorkerSandboxStep
  startedAt: number
  timer: NodeJS.Timeout
}

export const SandboxSetupBlocked = createExtensionPoint<
  (failure: SandboxSetupFailure) => Promise<void>
>('workcell/sandbox-setup-blocked')

type EndBlockedSetup = (failure: SandboxSetupFailure) => Promise<void>

type SetupSession = {
  record: RecordSetup
  current: () => SandboxSetupState
  settled: () => Promise<SandboxSetupState>
  endBlocked: EndBlockedSetup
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

function withStepStarted(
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

function withStepEnded(setup: SandboxSetupState, endedAt: number) {
  return {
    ...setup,
    steps: closeRunningSteps(setup.steps, endedAt, { failed: false })
  }
}

function withStepFailed(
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

export type SetupAttempt = {
  steps: ReturnType<typeof setupSteps>
  signal: AbortSignal
}

export function endedSetup(endedAt: number): SetupChange {
  return (setup) => {
    return withSetupEnded(setup, endedAt)
  }
}

export async function untilStopped<Result>(
  attempt: Promise<Result>,
  signal: AbortSignal
) {
  const abandoned = Promise.withResolvers<never>()
  let timer: NodeJS.Timeout | null = null
  using _abortListener = addAbortListener(signal, () => {
    timer = setTimeout(() => {
      abandoned.reject(signal.reason)
    }, ABANDON_AFTER_ABORT_MS)
  })

  try {
    const result = await Promise.race([attempt, abandoned.promise])
    signal.throwIfAborted()

    return result
  } finally {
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

type SetupListener = (threadId: string) => void

function setupPlugin(
  sessions: Map<string, SetupSession>,
  listeners: ReadonlySet<SetupListener>
) {
  return definePlugin({
    name: SANDBOX_SETUP_PLUGIN,
    setup: async (setupContext) => {
      const { threadId } = setupContext.session
      const state = setupContext.state(NO_SETUP)
      let current = await state.get()
      let written = Promise.resolve(current)

      const write = async (change: SetupChange) => {
        try {
          current = await state.update(change)
          setupContext.emit(WorkerSandboxSetup, current)

          for (const listener of listeners) {
            listener(threadId)
          }
        } catch (error) {
          setupContext.logger.warn('sandbox setup step not kept', { error })
        }

        return current
      }

      const session: SetupSession = {
        record: (change) => {
          written = write(change)

          return written
        },
        current: () => {
          return current
        },
        settled: () => {
          return written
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

export function createSetupSessions() {
  const sessions = new Map<string, SetupSession>()
  const listeners = new Set<SetupListener>()

  const runningStepOf = (threadId: string) => {
    return runningSetupStepOf(sessions.get(threadId)?.current())
  }

  return {
    plugin: setupPlugin(sessions, listeners),
    runningStepOf,
    onSetupChange: (listener: SetupListener) => {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    isInSetup: (threadId: string) => {
      return runningStepOf(threadId) !== undefined
    },
    recordOf: (threadId: string): RecordSetup => {
      return async (change) => {
        const session = sessions.get(threadId)

        return session === undefined ? change(NO_SETUP) : session.record(change)
      }
    },
    endBlocked: async (threadId: string) => {
      const session = sessions.get(threadId)
      const setup = await session?.settled()

      if (setup?.failure !== undefined) {
        await session?.endBlocked(setup.failure)
      }
    }
  }
}
