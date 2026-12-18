import { setInterval } from 'node:timers/promises'
import type { Chat, Message } from 'chat'
import {
  startLoop,
  type ReviewMessage,
  type ReviewSorter,
  type ReviewVerdict,
  type TeamPullRequest,
  type TeamReviews
} from '@workcell/core'
import { chatInputId } from '#/connection/chat-input-id.ts'
import type { LogLine } from '#/connection/chat-logger.ts'
import type { ChatMessage, ChatSurface } from '#/connection/chat-surface.ts'
import {
  formattedWords,
  textOf,
  type WordsOf
} from '#/connection/message-words.ts'
import {
  REVIEW_RELAY_LINES,
  type ReviewRelayLines
} from '#/prompts/review-relay.ts'
import { createFinishedWork } from './finished-work.ts'
import { createMissedMessages } from './missed-messages.ts'
import { reviewApproval, type ReviewApprovalClick } from './review-approval.ts'
import { briefCard, unreadCard } from './review-cards.ts'

const CATCH_UP_INTERVAL_MS = 300_000

const ATTEMPTS = 3

const CHAT_SYNTAX = /[<>@]/gu

const ENDED_STATES = new Set<TeamPullRequest['state']>(['merged', 'closed'])

type RelayLog = { info: LogLine; error: LogLine }

type PostedMessage = Pick<Message, 'id' | 'threadId' | 'author'>

type PostedWords = { message: ReviewMessage; threadOpening?: ReviewMessage }

type BriefParams = {
  key: string
  url: string
  threadId: string
  posted: PostedWords
}

type ReviewRelayParams = {
  chat: Chat
  surface: ChatSurface
  reviews: TeamReviews
  sort: ReviewSorter
  watchedChannel: string
  reviewChannel: string
  reviewers: readonly string[]
  approver: string
  logger: { child: (bindings: Record<string, unknown>) => RelayLog }
  wordsOf?: WordsOf
  messageUrl?: (threadId: string) => string | undefined
  lines?: ReviewRelayLines
}

export type ReviewRelayRoute = {
  watchedChannel: string
  take: (message: PostedMessage) => Promise<void>
  approve: (click: ReviewApprovalClick) => Promise<void>
}

function plain(text: string) {
  return text.replaceAll(CHAT_SYNTAX, '')
}

export function createReviewRelay({
  chat,
  surface,
  reviews,
  sort,
  watchedChannel,
  reviewChannel,
  reviewers,
  approver,
  logger,
  wordsOf = formattedWords,
  messageUrl,
  lines = REVIEW_RELAY_LINES
}: ReviewRelayParams) {
  const log = logger.child({ module: 'review-relay' })
  const { runOnce } = createFinishedWork(() => {
    return chat.getState()
  })
  const readMissed = createMissedMessages(chat, watchedChannel)
  const unfinished = new Map<string, PostedMessage>()
  const failures = new Map<string, number>()

  const mention = (userId: string) => {
    return chat.channel(reviewChannel).mentionUser(userId)
  }

  const wordsIn = (message: Message): ReviewMessage => {
    return {
      author: message.author.fullName,
      text: textOf(message, wordsOf)
    }
  }

  const readPosted = async (
    threadId: string,
    messageId: string
  ): Promise<PostedWords | null> => {
    const { adapter } = chat.thread(threadId)
    const [message, opening] = await Promise.all([
      adapter.fetchMessage?.(threadId, messageId),
      adapter.fetchMessages(threadId, { direction: 'forward', limit: 1 })
    ])
    const [first] = opening.messages

    if (message === null || message === undefined) {
      return null
    }

    return first === undefined || first.id === message.id
      ? { message: wordsIn(message) }
      : { message: wordsIn(message), threadOpening: wordsIn(first) }
  }

  const post = async (message: ChatMessage) => {
    await surface.post({ target: { channelId: reviewChannel }, message })
  }

  const cardOf = (
    pullRequest: TeamPullRequest,
    { kind, summary, focus, repeated, neverBlindPaths }: ReviewVerdict,
    threadId: string
  ) => {
    const { url, author = '?', teamReview } = pullRequest
    const card = { lines, pullRequest, messageUrl: messageUrl?.(threadId) }

    if (teamReview === 'not-needed') {
      return briefCard({ ...card, line: lines.notNeeded({ url, author }) })
    }

    const sorted = {
      url,
      author,
      summary: plain(summary),
      focus: plain(focus),
      repeated,
      neverBlindPaths
    }

    return kind === 'blind'
      ? briefCard({ ...card, line: lines.blind(sorted), approver })
      : briefCard({
          ...card,
          line: lines.review({
            ...sorted,
            mentions: reviewers.map(mention).join(' ')
          })
        })
  }

  const brief = async (url: string, threadId: string, posted: PostedWords) => {
    const pullRequest = await reviews.read(url)

    if (pullRequest === null) {
      throw new Error(`The host reads no pull request at ${url}.`)
    }

    const { state, teamReview } = pullRequest

    if (ENDED_STATES.has(state) || teamReview === 'given') {
      log.info({ url, state, teamReview }, 'a settled request left alone')

      return
    }

    const approvedBefore =
      teamReview === 'awaited' ? await reviews.approvedLike(pullRequest) : []
    const verdict = await sort({
      ...posted,
      threadId,
      pullRequest,
      approvedBefore
    })

    if (!verdict.isRequest) {
      log.info({ url }, 'a message that asks for no approval left alone')

      return
    }

    await post(cardOf(pullRequest, verdict, threadId))
    log.info({ url, teamReview, kind: verdict.kind }, 'review request relayed')
  }

  const briefOrGiveUp = async ({ key, url, threadId, posted }: BriefParams) => {
    const failed = failures.get(key) ?? 0

    if (failed >= ATTEMPTS) {
      await post(
        unreadCard({
          line: lines.unread(url),
          lines,
          messageUrl: messageUrl?.(threadId)
        })
      )

      return
    }

    try {
      await brief(url, threadId, posted)
    } catch (error) {
      failures.set(key, failed + 1)
      throw error
    }
  }

  const relay = async (key: string, { threadId, id }: PostedMessage) => {
    const posted = await readPosted(threadId, id)

    if (posted === null) {
      return
    }

    const own = reviews.urlsIn(posted.message.text)
    const urls =
      own.length > 0 ? own : reviews.urlsIn(posted.threadOpening?.text ?? '')
    const errors = await Array.fromAsync(urls, async (url) => {
      const urlKey = `${key}:${url}`

      try {
        await runOnce(urlKey, async () => {
          await briefOrGiveUp({ key: urlKey, url, threadId, posted })
        })

        return []
      } catch (error) {
        return [error]
      }
    })

    if (errors.flat().length > 0) {
      throw new AggregateError(errors.flat(), 'Some briefs are not posted.')
    }
  }

  const take = async (message: PostedMessage) => {
    const { id, threadId, author } = message

    if (author.isBot === true || reviewers.includes(author.userId)) {
      return
    }

    const key = `review-request:${chatInputId(threadId, id)}`

    try {
      await runOnce(key, async () => {
        await relay(key, message)
      })
      unfinished.delete(key)
    } catch (error) {
      unfinished.set(key, message)
      log.error(
        { threadId, messageId: id, error },
        'review request not finished: the next pass takes it again'
      )
    }
  }

  const catchUp = async () => {
    try {
      const missed = await readMissed()
      await Array.fromAsync([...unfinished.values(), ...missed], take)
    } catch (error) {
      log.error({ error }, 'watched channel not read: the next pass reads it')
    }
  }

  const keepCatchingUp = async (signal: AbortSignal) => {
    await catchUp()

    try {
      for await (const pass of setInterval(CATCH_UP_INTERVAL_MS, catchUp, {
        signal
      })) {
        await pass()
      }
    } catch (error) {
      if (!signal.aborted) {
        throw error
      }
    }
  }

  return {
    watchedChannel,
    take,
    catchUp,
    approve: reviewApproval({
      surface,
      reviews,
      approver,
      mention,
      lines,
      log
    }),
    start: () => {
      return startLoop(keepCatchingUp)
    }
  }
}
