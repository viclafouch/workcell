import type { HarnessHost } from '@tanstack/ai-harness'
import { HOST_USER } from '#/host/access.ts'
import type { WorkerTask } from '#/workers/start/worker-task.ts'
import {
  listedWorkerOf,
  type ListedWorker
} from '#/workers/view/live-workers.ts'
import type { WorkerHarness } from './harness.ts'

type WorkerRegistryParams = {
  host: HarnessHost
  harness: WorkerHarness
}

export function createWorkerRegistry({ host, harness }: WorkerRegistryParams) {
  const readEntries = async (withArchived: boolean) => {
    const { entries } = await host.sessions.list({
      user: HOST_USER,
      harness: harness.name,
      withArchived
    })

    return entries
  }

  const readWorkers = async (withArchived = false): Promise<ListedWorker[]> => {
    const entries = await readEntries(withArchived)

    return entries.flatMap((entry) => {
      return listedWorkerOf(entry) ?? []
    })
  }

  return {
    readWorkers,
    readFinishedWorkers: async (since: Temporal.Instant) => {
      const entries = await readEntries(true)

      return entries.flatMap((entry) => {
        const worker =
          entry.archived === true ? listedWorkerOf(entry) : undefined
        const outcome = worker?.outcome

        return worker !== undefined &&
          outcome !== undefined &&
          outcome.changedAt >= since.epochMilliseconds
          ? [{ ...worker, outcome }]
          : []
      })
    },
    findWorkerOfInput: async (inputId: string) => {
      const workers = await readWorkers(true)

      return workers.find((worker) => {
        return worker.inputId === inputId
      })
    },
    findSameTask: async ({
      starter,
      repository,
      task,
      subject
    }: WorkerTask) => {
      const workers = await readWorkers()

      return workers.find((worker) => {
        return (
          worker.starterId === starter.id &&
          worker.repository === repository &&
          worker.task === task &&
          worker.subject === subject
        )
      })
    },
    takenInputIds: async () => {
      const workers = await readWorkers(true)

      return new Set(
        workers.flatMap(({ inputId }) => {
          return inputId ?? []
        })
      )
    }
  }
}

export type WorkerRegistry = ReturnType<typeof createWorkerRegistry>
