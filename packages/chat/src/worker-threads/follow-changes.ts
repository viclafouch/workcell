import type { WorkerChange, WorkerMetadata } from '@workcell/core'
import type {
  ChatIdentity,
  ChatMessage,
  ChatSurface
} from '#/connection/chat-surface.ts'
import { openedThreadSchema, threadOf } from './worker-thread-metadata.ts'
import type { ThreadStatus } from './worker-thread-status.ts'

type FollowChangesParams = {
  identityOf: (worker: string) => ChatIdentity
  surface: ChatSurface
  status: ThreadStatus
  openingOf: (
    metadata: WorkerMetadata,
    isOpen: boolean
  ) => { message: ChatMessage }
}

export function followChanges({
  identityOf,
  surface,
  status,
  openingOf
}: FollowChangesParams) {
  return async (change: WorkerChange) => {
    const threadId = threadOf(change.worker)

    if (threadId === undefined) {
      return
    }

    if (change.type === 'finished') {
      const identity = identityOf(change.worker.name)
      const opening = openedThreadSchema.safeParse(change.worker).data
        ?.chatOpening

      if (change.worker.report !== undefined) {
        await surface.post({
          target: { threadId },
          identity,
          message: { markdown: change.worker.report }
        })
      }

      await status.close(threadId, identity)

      if (opening !== undefined) {
        await surface.edit({
          threadId,
          messageId: opening.messageId,
          message: openingOf(change.worker, false).message
        })
      }

      return
    }

    await status.showLive(threadId, change.worker)
  }
}
