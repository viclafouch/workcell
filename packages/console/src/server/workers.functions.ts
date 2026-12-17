import { z } from 'zod'
import { createServerFn } from '@tanstack/react-start'
import { withLinks } from './worker-links.ts'

const threadInputSchema = z.object({ threadId: z.string().min(1) })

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

export const getFinishedDays = createServerFn({ method: 'GET' }).handler(
  ({ context }) => {
    return context.workers.finishedDays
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
