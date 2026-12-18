import type { ChatMiddleware } from '@tanstack/ai'
import { definePlugin } from '@tanstack/ai-harness'
import {
  joinCutOffAnswer,
  pausedInterrupts,
  todosOf,
  WorkerSandboxSetup,
  type WorkerMetadata
} from '@workcell/core'
import type {
  ChatIdentity,
  ChatMessage,
  ChatSurface
} from '#/connection/chat-surface.ts'
import type { SentFileSource } from '#/files/sent-file-uploads.ts'
import { CHAT_LINES, type ChatLines } from '#/prompts/chat.ts'
import { followChanges } from './follow-changes.ts'
import { postLineOnce, type LinePosterOptions } from './line-poster.ts'
import {
  identityOfProfile,
  workerProfiles,
  type WorkerProfile
} from './worker-profiles.ts'
import {
  approvalCard,
  planCard,
  workerOpening,
  type WorkerThreadLink
} from './worker-thread-cards.ts'
import {
  threadMetadataSchema,
  threadOf,
  workerThreadOf,
  type OpenedThreadMetadata,
  type ThreadMetadata
} from './worker-thread-metadata.ts'
import {
  markAsked,
  messageOfChunk,
  postQuestions,
  type ThreadPosts
} from './worker-thread-posts.ts'
import {
  routeOfThread,
  type WorkerLog,
  type WorkerThreadRoutesOptions
} from './worker-thread-routes.ts'
import { createThreadStatus } from './worker-thread-status.ts'
import {
  stoppedWait,
  unaskedApprovals,
  waitIdOf,
  waitsOfKind,
  type PostedWait,
  type StoppedWait
} from './worker-waits.ts'

const THREAD_PLUGIN = 'workcell/chat-worker-thread'

const TODO_WRITE = 'todo_write'

type OpenedThread = { threadId: string; identity: ChatIdentity }

type WorkerThreadState = { opened?: OpenedThread }

type CreateWorkerThreadsParams = {
  surface: ChatSurface
  channelId: string
  workers: readonly WorkerProfile[]
  allowedStarters: readonly string[]
  logger: { child: (bindings: Record<string, unknown>) => WorkerLog }
  links?: (worker: WorkerMetadata) => readonly WorkerThreadLink[]
  lines?: ChatLines
  sentFiles?: SentFileSource
}

function noLinks(): WorkerThreadLink[] {
  return []
}

export function createWorkerThreads({
  surface,
  channelId,
  workers: profiles,
  allowedStarters,
  logger,
  links: linksOf = noLinks,
  lines = CHAT_LINES,
  sentFiles
}: CreateWorkerThreadsParams) {
  const profileOf = workerProfiles(profiles)

  const identityOf = (worker: string) => {
    return identityOfProfile(profileOf(worker))
  }

  const status = createThreadStatus({ surface, identityOf, lines, logger })

  const openingOf = (metadata: WorkerMetadata, isOpen: boolean) => {
    return workerOpening({
      metadata,
      title: profileOf(metadata.name).title,
      links: linksOf(metadata),
      approvers: allowedStarters,
      lines,
      isOpen
    })
  }

  const followOpenedThread = async (threadId: string, worker: string) => {
    try {
      await surface.subscribe(threadId)
      await surface.setStatus(threadId, 'processing', identityOf(worker))
    } catch (error) {
      logger
        .child({ module: 'chat', worker })
        .error({ error, threadId }, 'worker thread opened, not followed')
    }
  }

  const open = async (
    metadata: WorkerMetadata
  ): Promise<OpenedThreadMetadata> => {
    const { linksKey, message } = openingOf(metadata, true)
    const opening = await surface.post({
      target: { channelId },
      identity: identityOf(metadata.name),
      message
    })
    await followOpenedThread(opening.threadId, metadata.name)

    return {
      chatThreadId: opening.threadId,
      chatOpening: { messageId: opening.messageId, links: linksKey }
    }
  }

  const plugin = definePlugin({
    name: THREAD_PLUGIN,
    metadataSchema: threadMetadataSchema,
    setup: (setupContext) => {
      const posted = setupContext.state<ThreadPosts>({ askedWaits: [] })
      const workerThread: WorkerThreadState = {}
      const stoppedWaits: StoppedWait[] = []

      const safely = async (what: string, work: () => Promise<void>) => {
        try {
          await work()
        } catch (error) {
          setupContext.logger.error(`[${THREAD_PLUGIN}] The ${what} failed.`, {
            error,
            threadId: setupContext.session.threadId
          })
        }
      }

      const mergeMetadata = async (extra: Partial<ThreadMetadata>) => {
        await setupContext.session.updateIndexEntry((current) => {
          return current.metadata === undefined
            ? {}
            : { metadata: { ...current.metadata, ...extra } }
        })
      }

      const refreshLinks = async (metadata: ThreadMetadata) => {
        const { chatThreadId, chatOpening } = metadata

        if (chatThreadId === undefined || chatOpening === undefined) {
          return
        }

        const { linksKey, message } = openingOf(metadata, true)

        if (chatOpening.links === linksKey) {
          return
        }

        await surface.edit({
          threadId: chatThreadId,
          messageId: chatOpening.messageId,
          message
        })
        await mergeMetadata({
          chatOpening: { ...chatOpening, links: linksKey }
        })
      }

      const openThread = async () => {
        const entry = await setupContext.session.indexEntry()
        const metadata = entry?.metadata

        if (metadata === undefined) {
          return
        }

        const identity = identityOf(metadata.name)
        const openedThreadId = threadOf(metadata)

        if (openedThreadId !== undefined) {
          workerThread.opened = { threadId: openedThreadId, identity }
          await refreshLinks(metadata)

          return
        }

        const opened = await open(metadata)
        await mergeMetadata(opened)
        workerThread.opened = { threadId: opened.chatThreadId, identity }
      }

      const postInThread = async (message: ChatMessage) => {
        if (workerThread.opened === undefined) {
          return
        }

        const { threadId, identity } = workerThread.opened
        await surface.post({ target: { threadId }, identity, message })
      }

      const showPlan = async () => {
        const todos = todosOf(setupContext.session.snapshot().plugins)

        if (workerThread.opened === undefined || !todos) {
          return
        }

        const { threadId, identity } = workerThread.opened
        const message = planCard(todos, lines)
        const { planMessageId } = await posted.get()

        if (planMessageId !== undefined) {
          await surface.edit({ threadId, messageId: planMessageId, message })

          return
        }

        const plan = await surface.post({
          target: { threadId },
          identity,
          message
        })
        await posted.update((current) => {
          return { ...current, planMessageId: plan.messageId }
        })
      }

      const askWaits = async (waits: readonly PostedWait[]) => {
        if (workerThread.opened !== undefined) {
          await postQuestions(
            { surface, posted, ...workerThread.opened },
            waits
          )
        }
      }

      const askApprovals = async (waits: readonly PostedWait[]) => {
        const { askedWaits } = await posted.get()
        const approvals = unaskedApprovals(waits, askedWaits)

        if (workerThread.opened === undefined || approvals.length === 0) {
          return
        }

        await postInThread(
          approvalCard({ approvals, approvers: allowedStarters, lines })
        )
        await markAsked(posted, approvals.map(waitIdOf))
      }

      status.followSetupEvents({
        listen: (handler) => {
          setupContext.on(WorkerSandboxSetup, handler)
        },
        readWorkerThread: async () => {
          const entry = await setupContext.session.indexEntry()

          return workerThreadOf(entry?.metadata)
        },
        safely
      })

      const threadMessages: ChatMiddleware = {
        name: THREAD_PLUGIN,
        onStart: () => {
          stoppedWaits.splice(0)
        },
        onChunk: async ({ messages }, chunk) => {
          const eventMessage = await messageOfChunk(chunk, sentFiles)

          if (eventMessage !== undefined) {
            await safely('event post', () => {
              return postInThread(eventMessage)
            })
          }

          const waits = (pausedInterrupts(chunk) ?? []).map((interrupt) => {
            return stoppedWait(interrupt, messages)
          })
          stoppedWaits.push(
            ...waitsOfKind(waits, 'question'),
            ...waitsOfKind(waits, 'approval')
          )
          const limitStops = waitsOfKind(waits, 'human')

          if (limitStops.length > 0) {
            await safely('limit question post', () => {
              return askWaits(limitStops)
            })
          }
        },
        onAfterToolCall: async (_ctx, { toolName, ok }) => {
          if (ok && toolName === TODO_WRITE) {
            await safely('plan update', showPlan)
          }
        },
        onFinish: async ({ messages }, { content }) => {
          const waits = stoppedWaits.splice(0)
          const answer = joinCutOffAnswer(messages, content).trim()
          await safely('answer post', async () => {
            if (answer !== '') {
              await postInThread({ markdown: answer })
            }
          })
          await safely('question post', () => {
            return askWaits(waitsOfKind(waits, 'question'))
          })
          await safely('approval post', () => {
            return askApprovals(waitsOfKind(waits, 'approval'))
          })
          await safely('links refresh', async () => {
            const entry = await setupContext.session.indexEntry()

            if (entry?.metadata !== undefined) {
              await refreshLinks(entry.metadata)
            }
          })
        }
      }

      return {
        onTurnStart: async () => {
          await safely('thread start', openThread)
        },
        middleware: [threadMessages]
      }
    }
  })

  const follow = followChanges({ identityOf, surface, status, openingOf })

  const linePoster = (options: LinePosterOptions) => {
    return postLineOnce({ ...options, surface, identityOf })
  }

  const routes = ({ liveWorkers, workers }: WorkerThreadRoutesOptions) => {
    return (chatThreadId: string) => {
      return routeOfThread({
        chatThreadId,
        liveWorkers,
        workers,
        surface,
        status,
        allowedStarters,
        logger,
        lines
      })
    }
  }

  return { plugin, open, follow, linePoster, routes }
}
