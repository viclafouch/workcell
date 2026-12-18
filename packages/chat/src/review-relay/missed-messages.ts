import type { Chat, Message } from 'chat'
import { z } from 'zod'

const WINDOW = { hours: 72 }

const THREADS_READ = 50

type WatchStart = { since?: number }

async function messagesSince(messages: AsyncIterable<Message>, since: number) {
  const recent: Message[] = []

  for await (const message of messages) {
    if (message.metadata.dateSent.getTime() < since) {
      break
    }

    recent.push(message)
  }

  return recent.toReversed()
}

export function createMissedMessages(chat: Chat, channelId: string) {
  const lastReplies = new Map<string, number>()
  const watched: WatchStart = {}

  const readWatchStart = async () => {
    const state = chat.getState()
    const key = `review-relay:watched-since:${channelId}`
    await state.setIfNotExists(key, Temporal.Now.instant().epochMilliseconds)

    return z.number().parse(await state.get(key))
  }

  return async () => {
    watched.since ??= await readWatchStart()
    const since = Math.max(
      watched.since,
      Temporal.Now.instant().subtract(WINDOW).epochMilliseconds
    )
    const posted = await messagesSince(chat.channel(channelId).messages, since)
    const { threads } = await chat.history.channel.listThreads(channelId, {
      limit: THREADS_READ
    })
    const moved = threads.flatMap(({ id, lastReplyAt }) => {
      const repliedAt = lastReplyAt?.getTime() ?? 0

      return repliedAt >= since && repliedAt !== lastReplies.get(id)
        ? [{ id, repliedAt }]
        : []
    })
    const replies = await Array.fromAsync(moved, async ({ id, repliedAt }) => {
      const read = await messagesSince(chat.thread(id).messages, since)
      lastReplies.set(id, repliedAt)

      return read
    })

    return [...posted, ...replies.flat()]
  }
}
