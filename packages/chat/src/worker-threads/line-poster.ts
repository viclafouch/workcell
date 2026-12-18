import type { AnyHarness, HarnessHost } from '@tanstack/ai-harness'
import { HOST_USER, type LiveWorker, type ThreadLine } from '@workcell/core'
import type { ChatIdentity, ChatSurface } from '#/connection/chat-surface.ts'
import { postedLinesSchema, threadOf } from './worker-thread-metadata.ts'

export type LinePosterOptions = {
  liveWorkers: () => LiveWorker[]
  host: Pick<HarnessHost, 'sessions'>
  harness: AnyHarness
}

export function postLineOnce({
  liveWorkers,
  host,
  harness,
  surface,
  identityOf
}: LinePosterOptions & {
  surface: ChatSurface
  identityOf: (worker: string) => ChatIdentity
}) {
  return async ({ threadId, inputId, line }: ThreadLine) => {
    const worker = liveWorkers().find((live) => {
      return live.threadId === threadId
    })
    const chatThreadId = threadOf(worker)

    if (worker === undefined || chatThreadId === undefined) {
      return
    }

    const { chatPostedLines } = postedLinesSchema.parse(worker)

    if (chatPostedLines.includes(inputId)) {
      return
    }

    await surface.post({
      target: { threadId: chatThreadId },
      identity: identityOf(worker.name),
      message: { markdown: line }
    })
    await host.sessions.update({
      user: HOST_USER,
      harness,
      threadId,
      update: (entry) => {
        return entry.metadata === undefined
          ? {}
          : {
              metadata: {
                ...entry.metadata,
                chatPostedLines: [
                  ...postedLinesSchema.parse(entry.metadata).chatPostedLines,
                  inputId
                ]
              }
            }
      }
    })
  }
}
