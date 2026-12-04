import type { StreamChunk } from '@tanstack/ai'
import type { PluginState } from '@tanstack/ai-harness'
import { sentFileOfChunk } from '@workcell/core'
import { cardOfChunk } from '#/cards/card-activity.ts'
import type {
  ChatIdentity,
  ChatMessage,
  ChatSurface
} from '#/connection/chat-surface.ts'
import { takeUploads, type SentFileSource } from '#/files/sent-file-uploads.ts'
import type { PostedWait } from './worker-waits.ts'

export type ThreadPosts = {
  planMessageId?: string
  askedWaits: string[]
}

export async function markAsked(
  posted: PluginState<ThreadPosts>,
  waitIds: readonly string[]
) {
  await posted.update((current) => {
    return { ...current, askedWaits: [...current.askedWaits, ...waitIds] }
  })
}

type QuestionTarget = {
  surface: ChatSurface
  posted: PluginState<ThreadPosts>
  threadId: string
  identity: ChatIdentity
}

export async function postQuestions(
  { surface, posted, threadId, identity }: QuestionTarget,
  waits: readonly PostedWait[]
) {
  const { askedWaits } = await posted.get()
  const unasked = waits.filter(({ waitId }) => {
    return !askedWaits.includes(waitId)
  })

  for (const { waitId, text } of unasked) {
    // oxlint-disable-next-line no-await-in-loop -- the questions post in order, each one marked asked before the next, so a restart posts none twice
    await surface.post({
      target: { threadId },
      identity,
      message: { markdown: text }
    })
    // oxlint-disable-next-line no-await-in-loop -- the questions post in order, each one marked asked before the next, so a restart posts none twice
    await markAsked(posted, [waitId])
  }
}

export async function messageOfChunk(
  chunk: StreamChunk,
  sentFiles?: SentFileSource
): Promise<ChatMessage | undefined> {
  const card = cardOfChunk(chunk)

  if (card !== undefined) {
    return { card }
  }

  const sentFile = sentFileOfChunk(chunk)
  const files =
    sentFile === undefined ? [] : await takeUploads(sentFiles, [sentFile])

  return files.length === 0 ? undefined : { markdown: '', files }
}
