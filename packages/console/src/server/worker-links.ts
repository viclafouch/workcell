import type { WorkerView } from '@workcell/core'
import { chatAdapterOf } from '#/lib/chat-input.ts'
import type { ConsoleContext } from './console-context.ts'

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
