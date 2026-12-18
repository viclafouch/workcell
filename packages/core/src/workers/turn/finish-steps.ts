import type { Tracer } from '@opentelemetry/api'
import type { HarnessHost, PluginSetupContext } from '@tanstack/ai-harness'
import {
  capUsdOf,
  spentUsdOf,
  type TaskBudget,
  type TaskSpending
} from '#/budget/spending.ts'
import { HOST_USER } from '#/host/access.ts'
import type { TaskEnd, WorkerMetadata } from '#/session/metadata.ts'
import { taskAttributes } from '#/telemetry/worker-telemetry.ts'
import type { NamedWorker, WorkerLog } from '#/workers/named-worker.ts'
import {
  withIntervention,
  type NewIntervention
} from '#/workers/people/interventions.ts'
import type { SandboxSetupFailure } from '#/workers/sandbox/setup-state.ts'
import type { WorkerSandbox } from '#/workers/sandbox/worker-sandbox.ts'

type IndexEntry = { metadata?: WorkerMetadata }

type IndexEntryUpdate = (current: IndexEntry) => IndexEntry

export type WorkerEnd = {
  worker: NamedWorker
  report?: string
  outcome: TaskEnd
  endedBy?: string
  intervention?: NewIntervention
  spending: TaskSpending
  updateIndexEntry: (
    update: IndexEntryUpdate
  ) => Promise<IndexEntry | undefined>
}

type FinishStep = { name: string; run: () => Promise<void> }

export async function blockedSetupEnd(
  session: PluginSetupContext<WorkerMetadata>['session'],
  { step, cause }: SandboxSetupFailure
): Promise<WorkerEnd> {
  const entry = await session.indexEntry()

  return {
    worker: { threadId: session.threadId, name: entry?.metadata?.name },
    outcome: {
      value: 'blocked',
      cause: `The sandbox setup failed twice, at its ${step} step: ${cause}`
    },
    spending: session.snapshot(),
    updateIndexEntry: async (update) => {
      return session.updateIndexEntry(update)
    }
  }
}

type FinishStepsParams = WorkerEnd &
  TaskBudget & {
    tracer: Tracer
    log: WorkerLog
    destroySandbox: () => Promise<void>
    workerSandbox: Pick<WorkerSandbox, 'forget'>
    host: HarnessHost
    freePlace: () => void
  }

function takeoverOf(by: string | undefined, cause: string | undefined) {
  return { id: 'takeover', kind: 'takeover' as const, by, cause }
}

export function finishSteps({
  worker,
  report,
  outcome,
  endedBy,
  intervention,
  spending,
  updateIndexEntry,
  pricing,
  defaultLimits,
  tracer,
  log,
  destroySandbox,
  workerSandbox,
  host,
  freePlace
}: FinishStepsParams): FinishStep[] {
  return [
    {
      name: 'outcome',
      run: async () => {
        const entry = await updateIndexEntry((current) => {
          if (current.metadata === undefined) {
            return {}
          }

          const recorded = current.metadata.outcome
          const { endedAt, ...end } = outcome
          const taskOutcome =
            recorded?.value === outcome.value
              ? recorded
              : {
                  ...end,
                  costUsd: spentUsdOf(pricing, spending),
                  budgetUsd: capUsdOf(spending.plugins, defaultLimits),
                  changedAt: endedAt ?? Temporal.Now.instant().epochMilliseconds
                }

          const endInterventions = [
            ...(intervention === undefined ? [] : [intervention]),
            ...(outcome.value === 'manual'
              ? [takeoverOf(endedBy, outcome.cause)]
              : [])
          ]

          return {
            metadata: endInterventions.reduce(withIntervention, {
              ...current.metadata,
              report,
              outcome: taskOutcome
            })
          }
        })
        const taskOutcome = entry?.metadata?.outcome

        if (taskOutcome === undefined) {
          return
        }

        log.info({ report, outcome: taskOutcome }, 'worker outcome')
        tracer
          .startSpan('workcell.task.outcome', {
            attributes: {
              ...taskAttributes(worker.threadId, entry?.metadata),
              'workcell.task.outcome': taskOutcome.value,
              'workcell.task.outcome.cause': taskOutcome.cause,
              'workcell.task.cost_usd': taskOutcome.costUsd
            }
          })
          .end()
      }
    },
    { name: 'destroy-sandbox', run: destroySandbox },
    {
      name: 'forget-changes',
      run: async () => {
        await workerSandbox.forget(worker)
      }
    },
    {
      name: 'archive',
      run: async () => {
        await host.sessions.archive({
          user: HOST_USER,
          threadId: worker.threadId
        })
        log.info({}, 'worker finished')
        freePlace()
      }
    }
  ]
}
