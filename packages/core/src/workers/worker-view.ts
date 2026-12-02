import { z } from 'zod'
import type { HarnessHost, PendingWait, WaitKind } from '@tanstack/ai-harness'
import { scrubSecrets } from '@tanstack/ai/byok'
import { capUsdOf, spentUsdOf, type ModelPricing } from '#/budget/budget.ts'
import type { BudgetLimits } from '#/budget/limits.ts'
import {
  interventionSchema,
  taskOutcomeSchema,
  type TaskOutcome
} from '#/session/metadata.ts'
import type { WorkerHarness } from './harness.ts'
import type { WorkerLifecycle } from './lifecycle.ts'
import { listedWorkerOf, type ListedWorker } from './live-workers.ts'
import type { TurnActivity, WorkerActivity } from './worker-activity.ts'
import type {
  SandboxInSetup,
  SandboxReady,
  WorkerSandbox
} from './worker-sandbox.ts'

export const workerViewSchema = z.object({
  threadId: z.string(),
  name: z.string(),
  repository: z.string(),
  model: z.string().optional(),
  topic: z.string(),
  subject: z.string().optional(),
  originThreadId: z.string().optional(),
  chatThreadId: z.string().optional(),
  startedAt: z.number(),
  lastActiveAt: z.number().optional(),
  phase: z.enum([
    'setup',
    'queued',
    'model',
    'tool',
    'waiting',
    'idle',
    'finished'
  ]),
  command: z.string().optional(),
  turnUsd: z.number().optional(),
  spentUsd: z.number(),
  budgetUsd: z.number().optional(),
  branch: z.string().optional(),
  pullRequest: z.string().optional(),
  pullRequestRevision: z.string().optional(),
  waits: z.array(
    z.custom<WaitKind>((value) => {
      return typeof value === 'string'
    })
  ),
  startupMs: z.number().optional(),
  sandboxFailure: z
    .object({
      step: z.enum(['create', 'clone', 'setup', 'restore', 'bind']),
      cause: z.string(),
      failedAt: z.number()
    })
    .optional(),
  outcome: taskOutcomeSchema
    .omit({ costUsd: true, budgetUsd: true })
    .optional(),
  interventions: z.array(interventionSchema),
  sandbox: z
    .discriminatedUnion('state', [
      z.object({
        state: z.literal('setup'),
        id: z.string().optional(),
        step: z.enum(['create', 'clone', 'setup', 'restore', 'bind']),
        commands: z.array(z.string()).optional(),
        elapsedMs: z.number()
      }),
      z.object({
        state: z.literal('ready'),
        id: z.string(),
        diff: z.string(),
        untrackedFiles: z.number(),
        memoryBytes: z.number().optional(),
        memoryMaxBytes: z.number().optional()
      })
    ])
    .optional()
})

export type WorkerView = z.infer<typeof workerViewSchema>

type InspectedSandbox = SandboxInSetup | SandboxReady | null

type WorkerFacts = {
  worker: ListedWorker
  activity: TurnActivity | undefined
  isQueued: boolean
  isInSetup: boolean
  pendingWaits: readonly Pick<PendingWait, 'turn' | 'kind'>[]
  spentUsd: number
  budgetUsd: number
  sandboxFailure: WorkerView['sandboxFailure']
}

type FinishedWorker = ListedWorker & { outcome: TaskOutcome }

type CreateWorkerViewParams = {
  host: HarnessHost
  harness: WorkerHarness
  readWorkers: () => Promise<ListedWorker[]>
  readFinishedWorkers: (since: Temporal.Instant) => Promise<FinishedWorker[]>
  finishedTaskDays: number
  lifecycle: Pick<WorkerLifecycle, 'isQueued'>
  activity: Pick<WorkerActivity, 'activityOf'>
  workerSandbox: Pick<
    WorkerSandbox,
    'isInSetup' | 'setupFailureOf' | 'inspect' | 'readDiff'
  >
  pricing: Pick<ModelPricing, 'costOfUsage'>
  defaultLimits: BudgetLimits
  secretValues: readonly string[]
}

export function firstLine(text: string) {
  return text.split('\n')[0] ?? text
}

function phaseOf({
  activity,
  isQueued,
  isInSetup,
  pendingWaits
}: WorkerFacts): WorkerView['phase'] {
  if (isInSetup) {
    return 'setup'
  }

  if (isQueued) {
    return 'queued'
  }

  if (activity !== undefined) {
    return activity.phase
  }

  return pendingWaits.some(({ turn }) => {
    return turn === true
  })
    ? 'waiting'
    : 'idle'
}

function sandboxViewOf(sandbox: InspectedSandbox): WorkerView['sandbox'] {
  if (sandbox === null) {
    return undefined
  }

  if (sandbox.state === 'setup') {
    return {
      state: 'setup',
      id: sandbox.id,
      step: sandbox.step,
      commands: 'commands' in sandbox ? sandbox.commands : undefined,
      elapsedMs: sandbox.elapsedMs
    }
  }

  return {
    state: 'ready',
    id: sandbox.id,
    diff: sandbox.diff,
    untrackedFiles: sandbox.untrackedFiles,
    memoryBytes: sandbox.memoryBytes,
    memoryMaxBytes: sandbox.memoryMaxBytes
  }
}

export function workerViewOf(facts: WorkerFacts): WorkerView {
  const {
    worker,
    activity,
    pendingWaits,
    spentUsd,
    budgetUsd,
    sandboxFailure
  } = facts

  return {
    threadId: worker.threadId,
    name: worker.name,
    repository: worker.repository,
    model: worker.model,
    topic: worker.subject ?? firstLine(worker.task),
    subject: worker.subject,
    originThreadId: worker.originThreadId,
    chatThreadId: worker.chatThreadId,
    startedAt: worker.createdAt,
    lastActiveAt: worker.updatedAt,
    phase: phaseOf(facts),
    command: activity?.command,
    turnUsd: activity?.turnUsd,
    spentUsd,
    budgetUsd,
    branch: worker.branch,
    pullRequest: worker.pullRequest,
    pullRequestRevision: worker.pullRequestRevision,
    waits: pendingWaits.map(({ kind }) => {
      return kind
    }),
    startupMs: worker.startupMs,
    sandboxFailure,
    interventions: worker.interventions ?? []
  }
}

export function finishedWorkerViewOf({
  outcome: { costUsd, budgetUsd, ...outcome },
  ...worker
}: FinishedWorker): WorkerView {
  return {
    threadId: worker.threadId,
    name: worker.name,
    repository: worker.repository,
    model: worker.model,
    topic: worker.subject ?? firstLine(worker.task),
    subject: worker.subject,
    originThreadId: worker.originThreadId,
    chatThreadId: worker.chatThreadId,
    startedAt: worker.createdAt,
    lastActiveAt: worker.updatedAt,
    phase: 'finished',
    spentUsd: costUsd,
    budgetUsd,
    branch: worker.branch,
    pullRequest: worker.pullRequest,
    pullRequestRevision: worker.pullRequestRevision,
    waits: [],
    startupMs: worker.startupMs,
    outcome,
    interventions: worker.interventions ?? []
  }
}

export function withSandboxView(
  view: WorkerView,
  sandbox: InspectedSandbox
): WorkerView {
  return {
    ...view,
    sandbox: sandboxViewOf(sandbox)
  }
}

export function createWorkerView({
  host,
  harness,
  readWorkers,
  readFinishedWorkers,
  finishedTaskDays,
  lifecycle,
  activity,
  workerSandbox,
  pricing,
  defaultLimits,
  secretValues
}: CreateWorkerViewParams) {
  const sandboxFailureOf = (threadId: string) => {
    const failure = workerSandbox.setupFailureOf(threadId)

    return failure === undefined
      ? undefined
      : { ...failure, cause: scrubSecrets(failure.cause, secretValues) }
  }

  const viewOf = async (worker: ListedWorker) => {
    const { threadId } = worker
    const observed = await host.observe(harness, { threadId })
    const { pendingWaits, plugins, usage } = await observed.snapshot()

    return workerViewOf({
      worker,
      activity: activity.activityOf(threadId),
      isQueued: lifecycle.isQueued(threadId),
      isInSetup: workerSandbox.isInSetup(threadId),
      pendingWaits,
      spentUsd: spentUsdOf(pricing, { usage, plugins }),
      budgetUsd: capUsdOf(plugins, defaultLimits),
      sandboxFailure: sandboxFailureOf(threadId)
    })
  }

  const viewLiveWorkers = async () => {
    const workers = await readWorkers()

    return Promise.all(workers.map(viewOf))
  }

  const viewWorker = async (threadId: string) => {
    const entry = await host.sessions.get({ threadId })
    const worker =
      entry?.harness === harness.name ? listedWorkerOf(entry) : undefined

    if (worker === undefined) {
      return null
    }

    if (entry?.archived !== true) {
      return viewOf(worker)
    }

    return worker.outcome === undefined
      ? null
      : finishedWorkerViewOf({ ...worker, outcome: worker.outcome })
  }

  const viewFinishedWorkers = async (since: Temporal.Instant) => {
    const workers = await readFinishedWorkers(since)

    return workers.map(finishedWorkerViewOf)
  }

  const recentFinishedWorkers = () => {
    return viewFinishedWorkers(
      Temporal.Now.zonedDateTimeISO('UTC')
        .subtract({ days: finishedTaskDays })
        .toInstant()
    )
  }

  const withFinishedWorkers = async (liveViews: Promise<WorkerView[]>) => {
    const [live, finished] = await Promise.all([
      liveViews,
      recentFinishedWorkers()
    ])

    return [...live, ...finished]
  }

  const inspectLiveWorkers = async () => {
    const views = await viewLiveWorkers()

    return Promise.all(
      views.map(async (view) => {
        return withSandboxView(view, await workerSandbox.inspect(view.threadId))
      })
    )
  }

  const viewWorkers = async () => {
    return withFinishedWorkers(viewLiveWorkers())
  }

  const inspectWorkers = async () => {
    return withFinishedWorkers(inspectLiveWorkers())
  }

  const readWorkerDiff = async (threadId: string) => {
    const diff = await workerSandbox.readDiff(threadId)

    return diff === null ? null : scrubSecrets(diff, secretValues)
  }

  return {
    viewWorkers,
    viewWorker,
    viewFinishedWorkers,
    inspectWorkers,
    readWorkerDiff
  }
}

export type ViewWorkers = ReturnType<typeof createWorkerView>['viewWorkers']
