import type { HarnessHost } from '@tanstack/ai-harness'
import { HOST_USER } from '#/host/access.ts'
import { stopWorkerTurn } from '#/workers/people/person-inputs.ts'
import type { WorkerLifecycle } from '#/workers/turn/lifecycle.ts'
import { listedWorkerOf } from '#/workers/view/live-workers.ts'
import type {
  CancelWorkerParams,
  WorkerFinish
} from '#/workers/worker-params.ts'
import type { WorkerHarness } from './harness.ts'

type WorkerSource = {
  host: HarnessHost
  harness: WorkerHarness
  lifecycle: WorkerLifecycle
}

export async function cancelWorkerTask(
  options: WorkerSource,
  { threadId, person }: CancelWorkerParams
) {
  const finish: WorkerFinish = {
    threadId,
    report: `${person.id} cancelled the task.`,
    outcome: { value: 'blocked', cause: `cancelled by ${person.id}` },
    intervention: { id: cancelIdOf(threadId), kind: 'stop', by: person.id }
  }
  await stopWorkerTurn(options, { threadId, user: person })

  if (await finishIdleWorker(options, finish)) {
    return
  }

  await using session = await options.host.open(options.harness, {
    user: HOST_USER,
    threadId
  })
  await session.whenIdle()
  await finishIdleWorker(options, finish)
}

export function cancelIdOf(threadId: string) {
  return `cancel:${threadId}`
}

export async function finishIdleWorker(
  { host, harness, lifecycle }: WorkerSource,
  { threadId, report, outcome, intervention }: WorkerFinish
) {
  const view = await host.observe(harness, { user: HOST_USER, threadId })
  const { status, usage, plugins } = await view.snapshot()

  if (status === 'running' || lifecycle.isQueued(threadId)) {
    return false
  }

  const entry = await host.sessions.get({ user: HOST_USER, threadId })
  const worker = entry === undefined ? undefined : listedWorkerOf(entry)

  if (worker === undefined || entry?.archived === true) {
    return true
  }

  await lifecycle.finish({
    worker: { threadId, name: worker.name },
    report,
    outcome,
    intervention,
    spending: { usage, plugins },
    updateIndexEntry: async (update) => {
      return host.sessions.update({
        user: HOST_USER,
        harness,
        threadId,
        update
      })
    }
  })

  return true
}
