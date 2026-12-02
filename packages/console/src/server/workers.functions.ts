import { z } from 'zod'
import { createServerFn } from '@tanstack/react-start'
import type { WorkerView } from '@workcell/core'
import type { ConsoleContext } from './console-context.ts'

const threadInputSchema = z.object({ threadId: z.string().min(1) })

const withLinks = (
  { traceUrl, pullRequests }: ConsoleContext,
  worker: WorkerView
) => {
  const { threadId, repository, branch } = worker

  return {
    ...worker,
    traceUrl: traceUrl?.(threadId),
    repositoryUrl: pullRequests?.repositoryUrl(repository),
    branchUrl:
      branch === undefined
        ? undefined
        : pullRequests?.branchUrl({ repository, branch })
  }
}

export const listWorkers = createServerFn({ method: 'GET' }).handler(
  async ({ context }) => {
    const workers = await context.workers.view()

    return workers.map((worker) => {
      return withLinks(context, worker)
    })
  }
)

export const getWorker = createServerFn({ method: 'GET' })
  .validator(threadInputSchema)
  .handler(async ({ context, data }) => {
    const worker = await context.workers.find(data.threadId)

    return worker === null ? null : withLinks(context, worker)
  })

export const getCapacity = createServerFn({ method: 'GET' }).handler(
  ({ context }) => {
    return context.workers.capacity
  }
)

export const listWorkerIdentities = createServerFn({ method: 'GET' }).handler(
  ({ context }) => {
    return context.workerIdentities ?? []
  }
)

export const getWorkerDiff = createServerFn({ method: 'GET' })
  .validator(threadInputSchema)
  .handler(async ({ context, data }) => {
    return context.workers.diff(data.threadId)
  })
