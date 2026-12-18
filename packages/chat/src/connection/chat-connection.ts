import type { ActionEvent, Attachment, Chat, Message, Thread } from 'chat'
import type { MessageFile, WorkerApproval } from '@workcell/core'
import { CHAT_LINES, type ChatLines } from '#/prompts/chat.ts'
import { APPROVE_REVIEW_ACTION } from '#/review-relay/review-cards.ts'
import type { ReviewRelayRoute } from '#/review-relay/review-relay.ts'
import { chatInputId } from './chat-input-id.ts'
import type { LogLine } from './chat-logger.ts'
import { formattedWords, textOf, type WordsOf } from './message-words.ts'

export const APPROVAL_ACTIONS = {
  once: 'worker_approval_once',
  reject: 'worker_approval_reject'
} as const

export const STOP_ACTION = 'worker_stop'

export type ChatPrompt = {
  thread: Thread
  user: string
  text: string
  files: readonly MessageFile[]
  inputId: string
}

export type ApprovalClick = {
  user: string
  waitId: string
  answer: WorkerApproval['answer']
  messageId: string
  asked: string
  tell: (text: string) => Promise<void>
}

export type OrchestratorRoute = {
  ask: (prompt: ChatPrompt) => Promise<void>
  reply: (prompt: ChatPrompt) => Promise<void>
  stop: (threadId: string, user: string) => Promise<void>
}

export type ThreadRoute = {
  reply: (prompt: ChatPrompt) => Promise<void>
  approve: (click: ApprovalClick) => Promise<void>
  stop: (user: string) => Promise<void>
}

type ConnectionLog = { info: LogLine; warn: LogLine }

type OpenChatConnectionParams = {
  chat: Chat
  orchestrator: OrchestratorRoute
  logger: { child: (bindings: Record<string, unknown>) => ConnectionLog }
  routeThread?: (threadId: string) => ThreadRoute | undefined
  lines?: ChatLines
  wordsOf?: WordsOf
  reviewRelay?: ReviewRelayRoute
}

function fileOf({ name, mimeType, size, type, fetchData }: Attachment) {
  return {
    name: name ?? type,
    mimeType: mimeType ?? '',
    size,
    read: async () => {
      if (fetchData === undefined) {
        throw new Error(`The chat gives no download for the file ${name}.`)
      }

      return new Uint8Array(await fetchData())
    }
  }
}

function promptOf(
  thread: Thread,
  message: Message,
  wordsOf: WordsOf
): ChatPrompt {
  return {
    thread,
    user: message.author.userId,
    text: textOf(message, wordsOf),
    files: message.attachments.map(fileOf),
    inputId: chatInputId(thread.id, message.id)
  }
}

async function askedText(event: ActionEvent, fallback: string) {
  const message = await event.adapter.fetchMessage?.(
    event.threadId,
    event.messageId
  )

  return message?.text || fallback
}

function tellerOf({ thread, user }: ActionEvent) {
  return async (text: string) => {
    await thread?.postEphemeral(
      user,
      { markdown: text },
      { fallbackToDM: false }
    )
  }
}

export async function openChatConnection({
  chat,
  orchestrator,
  logger,
  routeThread,
  lines = CHAT_LINES,
  wordsOf = formattedWords,
  reviewRelay
}: OpenChatConnectionParams) {
  const log = logger.child({ module: 'chat' })

  const routeOf = (threadId: string) => {
    return routeThread?.(threadId)
  }

  const isShared = (thread: Thread) => {
    if (thread.channelVisibility !== 'external') {
      return false
    }

    log.info(
      { threadId: thread.id },
      'a message of a shared channel left alone'
    )

    return true
  }

  const matchIsWatched = (thread: Thread) => {
    return thread.channelId === reviewRelay?.watchedChannel
  }

  const isLeftAlone = (thread: Thread, message: Message) => {
    return message.author.isBot === true || isShared(thread)
  }

  const handle = async (
    thread: Thread,
    message: Message,
    answer: (prompt: ChatPrompt) => Promise<void>
  ) => {
    if (matchIsWatched(thread)) {
      await reviewRelay?.take(message)

      return
    }

    if (!isLeftAlone(thread, message)) {
      await answer(promptOf(thread, message, wordsOf))
    }
  }

  chat.onNewMention(async (thread, message) => {
    await handle(thread, message, async (prompt) => {
      await thread.subscribe()
      await (routeOf(thread.id)?.reply ?? orchestrator.ask)(prompt)
    })
  })

  chat.onDirectMessage(async (thread, message) => {
    await handle(thread, message, orchestrator.ask)
  })

  chat.onSubscribedMessage(async (thread, message) => {
    await handle(thread, message, async (prompt) => {
      await (routeOf(thread.id)?.reply ?? orchestrator.reply)(prompt)
    })
  })

  chat.onAction(
    [APPROVAL_ACTIONS.once, APPROVAL_ACTIONS.reject],
    async (event) => {
      const tell = tellerOf(event)
      const route = routeOf(event.threadId)

      if (route === undefined || event.value === undefined) {
        log.info(
          { threadId: event.threadId, user: event.user.userId },
          'approval click with no worker thread left alone'
        )
        await tell(lines.settledApproval)

        return
      }

      await route.approve({
        user: event.user.userId,
        waitId: event.value,
        answer: event.actionId === APPROVAL_ACTIONS.once ? 'once' : 'reject',
        messageId: event.messageId,
        asked: await askedText(event, lines.approvalQuestion),
        tell
      })
    }
  )

  if (reviewRelay !== undefined) {
    chat.onNewMessage(async (thread, message) => {
      if (matchIsWatched(thread)) {
        await reviewRelay.take(message)
      }
    })

    chat.onAction(APPROVE_REVIEW_ACTION, async (event) => {
      if (event.value === undefined) {
        return
      }

      await reviewRelay.approve({
        user: event.user.userId,
        threadId: event.threadId,
        messageId: event.messageId,
        value: event.value,
        asked: await askedText(event, event.value),
        tell: tellerOf(event)
      })
    })
  }

  chat.onAction(STOP_ACTION, async (event) => {
    const route = routeOf(event.threadId)

    if (route === undefined) {
      await event.thread?.postEphemeral(
        event.user,
        { markdown: lines.noWorkerInThread },
        { fallbackToDM: false }
      )

      return
    }

    await route.stop(event.user.userId)
  })

  chat.onAgentSessionStopped(async ({ threadId, userId }) => {
    const route = routeOf(threadId)

    await (route === undefined
      ? orchestrator.stop(threadId, userId)
      : route.stop(userId))
  })

  await chat.initialize()
  log.info({}, 'The chat connection is open.')

  return {
    [Symbol.asyncDispose]: async () => {
      await chat.shutdown()
    }
  }
}
