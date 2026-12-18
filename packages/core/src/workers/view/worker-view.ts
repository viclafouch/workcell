import { z } from 'zod'
import type { PendingWait, WaitKind } from '@tanstack/ai-harness'
import {
  interventionSchema,
  taskOutcomeSchema,
  type TaskOutcome
} from '#/session/metadata.ts'
import { SANDBOX_STEP_NAMES } from '#/workers/sandbox/step-names.ts'
import type {
  SandboxInSetup,
  SandboxReady
} from '#/workers/sandbox/worker-sandbox.ts'
import type { ListedWorker } from './live-workers.ts'
import type { TurnActivity } from './worker-activity.ts'

const WAIT_KINDS = [
  'approval',
  'question',
  'sign-in',
  'client-tool',
  'human'
] as const satisfies readonly WaitKind[]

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
    z.object({
      waitId: z.string(),
      kind: z.enum(WAIT_KINDS),
      message: z.string().optional()
    })
  ),
  startupMs: z.number().optional(),
  sandboxFailure: z
    .object({
      step: z.enum(SANDBOX_STEP_NAMES),
      cause: z.string(),
      failedAt: z.number()
    })
    .optional(),
  outcome: taskOutcomeSchema
    .omit({ costUsd: true, budgetUsd: true })
    .optional(),
  report: z.string().optional(),
  interventions: z.array(interventionSchema),
  sandbox: z
    .discriminatedUnion('state', [
      z.object({
        state: z.literal('setup'),
        id: z.string().optional(),
        step: z.enum(SANDBOX_STEP_NAMES),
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
  pendingWaits: readonly Pick<
    PendingWait,
    'turn' | 'kind' | 'waitId' | 'message'
  >[]
  spentUsd: number
  budgetUsd: number
  sandboxFailure: WorkerView['sandboxFailure']
}

export type FinishedWorkerViewParams = ListedWorker & { outcome: TaskOutcome }

function firstLine(text: string) {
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

function baseViewOf(worker: ListedWorker) {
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
    branch: worker.branch,
    pullRequest: worker.pullRequest,
    pullRequestRevision: worker.pullRequestRevision,
    startupMs: worker.startupMs,
    interventions: worker.interventions ?? []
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
    ...baseViewOf(worker),
    phase: phaseOf(facts),
    command: activity?.command,
    turnUsd: activity?.turnUsd,
    spentUsd,
    budgetUsd,
    waits: pendingWaits.map(({ waitId, kind, message }) => {
      return { waitId, kind, message }
    }),
    sandboxFailure
  }
}

export function withTurnActivity(
  view: WorkerView,
  { phase, command, turnUsd }: TurnActivity
): WorkerView {
  const isBeforeTheTurn = view.phase === 'setup' || view.phase === 'queued'

  return {
    ...view,
    phase: isBeforeTheTurn ? view.phase : phase,
    command,
    turnUsd
  }
}

export function finishedWorkerViewOf({
  outcome: { costUsd, budgetUsd, ...outcome },
  ...worker
}: FinishedWorkerViewParams): WorkerView {
  return {
    ...baseViewOf(worker),
    phase: 'finished',
    spentUsd: costUsd,
    budgetUsd,
    waits: [],
    outcome,
    report: worker.report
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
