import type { Chat, Message } from 'chat'

const WINDOW = { hours: 72 }

const THREADS_READ = 50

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

  return async () => {
    const since = Temporal.Now.instant().subtract(WINDOW).epochMilliseconds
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
