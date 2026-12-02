import { z } from 'zod'
import { createServerFn } from '@tanstack/react-start'
import type { WorkerView } from '@workcell/core'
import { chatAdapterOf } from '#/lib/chat-input.ts'
import type { ConsoleContext } from './console-context.ts'

const threadInputSchema = z.object({ threadId: z.string().min(1) })

const chatThreadUrlOf = async (
  { chats }: ConsoleContext,
  chatThreadId: string | undefined
) => {
  if (chatThreadId === undefined) {
    return null
  }

  const adapter = chatAdapterOf(chatThreadId)
  const chat = chats?.find((candidate) => {
    return candidate.adapter === adapter
  })

  try {
    return (await chat?.threadUrl?.(chatThreadId)) ?? null
  } catch {
    return null
  }
}

const withLinks = async (context: ConsoleContext, worker: WorkerView) => {
  const { traceUrl, pullRequests } = context
  const { threadId, repository, branch } = worker

  return {
    ...worker,
    chatThreadUrl: await chatThreadUrlOf(context, worker.chatThreadId),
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

    return Promise.all(
      workers.map((worker) => {
        return withLinks(context, worker)
      })
    )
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
