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

const knownChatThreadUrlOf = (
  context: ConsoleContext,
  chatThreadId: string | undefined,
  known: Map<string, Promise<string | null>>
) => {
  if (chatThreadId === undefined) {
    return chatThreadUrlOf(context, chatThreadId)
  }

  const url = known.get(chatThreadId) ?? chatThreadUrlOf(context, chatThreadId)
  known.set(chatThreadId, url)

  return url
}

export const withLinks = async (
  context: ConsoleContext,
  worker: WorkerView,
  knownChatThreadUrls = new Map<string, Promise<string | null>>()
) => {
  const { traceUrl, pullRequests } = context
  const { threadId, repository, branch } = worker

  return {
    ...worker,
    chatThreadUrl: await knownChatThreadUrlOf(
      context,
      worker.chatThreadId,
      knownChatThreadUrls
    ),
    traceUrl: traceUrl?.(threadId),
    repositoryUrl: pullRequests?.repositoryUrl(repository),
    branchUrl:
      branch === undefined
        ? undefined
        : pullRequests?.branchUrl({ repository, branch })
  }
}

export type WorkerWithLinks = Awaited<ReturnType<typeof withLinks>>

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
