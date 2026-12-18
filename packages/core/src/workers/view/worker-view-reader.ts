import type { HarnessHost } from '@tanstack/ai-harness'
import { scrubSecrets } from '@tanstack/ai/byok'
import type { BudgetLimits } from '#/budget/limits.ts'
import { capUsdOf, spentUsdOf, type ModelPricing } from '#/budget/spending.ts'
import { HOST_USER } from '#/host/access.ts'
import type { WorkerHarness } from '#/workers/harness.ts'
import { sandboxSetupOf } from '#/workers/sandbox/setup-state.ts'
import type { WorkerSandbox } from '#/workers/sandbox/worker-sandbox.ts'
import type { WorkerLifecycle } from '#/workers/turn/lifecycle.ts'
import { listedWorkerOf, type ListedWorker } from './live-workers.ts'
import type { WorkerActivity } from './worker-activity.ts'
import {
  finishedWorkerViewOf,
  withSandboxView,
  workerViewOf,
  type FinishedWorkerViewParams,
  type WorkerView
} from './worker-view.ts'

type CreateWorkerViewParams = {
  host: HarnessHost
  harness: WorkerHarness
  readWorkers: () => Promise<ListedWorker[]>
  readFinishedWorkers: (
    since: Temporal.Instant
  ) => Promise<FinishedWorkerViewParams[]>
  finishedTaskDays: number
  lifecycle: Pick<WorkerLifecycle, 'isQueued'>
  activity: Pick<WorkerActivity, 'activityOf'>
  workerSandbox: Pick<WorkerSandbox, 'isInSetup' | 'inspect' | 'readDiff'>
  pricing: Pick<ModelPricing, 'costOfUsage'>
  defaultLimits: BudgetLimits
  secretValues: readonly string[]
}

export function finishedWindowStart(finishedTaskDays: number) {
  return Temporal.Now.zonedDateTimeISO('UTC')
    .subtract({ days: finishedTaskDays })
    .toInstant()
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
  const sandboxFailureOf = (plugins: Record<string, unknown>) => {
    const failure = sandboxSetupOf(plugins)?.failure

    return failure === undefined
      ? undefined
      : { ...failure, cause: scrubSecrets(failure.cause, secretValues) }
  }

  const viewOf = async (worker: ListedWorker) => {
    const { threadId } = worker
    const observed = await host.observe(harness, { user: HOST_USER, threadId })
    const { pendingWaits, plugins, usage } = await observed.snapshot()

    return workerViewOf({
      worker,
      activity: activity.activityOf(threadId),
      isQueued: lifecycle.isQueued(threadId),
      isInSetup: workerSandbox.isInSetup(threadId),
      pendingWaits,
      spentUsd: spentUsdOf(pricing, { usage, plugins }),
      budgetUsd: capUsdOf(plugins, defaultLimits),
      sandboxFailure: sandboxFailureOf(plugins)
    })
  }

  const viewLiveWorkers = async () => {
    const workers = await readWorkers()

    return Promise.all(workers.map(viewOf))
  }

  const viewWorker = async (threadId: string) => {
    const entry = await host.sessions.get({ user: HOST_USER, threadId })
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
    return viewFinishedWorkers(finishedWindowStart(finishedTaskDays))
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

export type WorkerViewReader = ReturnType<typeof createWorkerView>

export type ViewWorkers = WorkerViewReader['viewWorkers']
