import { once } from 'node:events'
import { AsyncQueuer } from '@tanstack/pacer'
import { createSignal } from '#/host/signal.ts'
import type { WorkerLog } from '#/workers/named-worker.ts'

export type TurnSlot = {
  threadId: string
  signal: AbortSignal
  started: PromiseWithResolvers<null>
  ended: PromiseWithResolvers<null>
}

function restartToFillTheFreeSlots(turns: AsyncQueuer<TurnSlot>) {
  turns.stop()
  turns.start()
}

export function createTurnQueue(maxRunningTurns: number) {
  const busyThreads = new Set<string>()
  const changes = createSignal<[threadId: string]>()

  const turns = new AsyncQueuer<TurnSlot>(
    async (slot) => {
      if (slot.signal.aborted) {
        return
      }

      slot.started.resolve(null)
      await slot.ended.promise
    },
    { concurrency: maxRunningTurns }
  )

  const open = (threadId: string, signal: AbortSignal): TurnSlot => {
    busyThreads.add(threadId)

    return {
      threadId,
      signal,
      started: Promise.withResolvers(),
      ended: Promise.withResolvers()
    }
  }

  const close = ({ threadId, ended }: TurnSlot) => {
    ended.resolve(null)
    busyThreads.delete(threadId)
  }

  const isBusy = (threadId: string) => {
    return busyThreads.has(threadId)
  }

  const waitForSlot = async (slot: TurnSlot, log: WorkerLog) => {
    if (slot.signal.aborted) {
      return
    }

    turns.addItem(slot)
    restartToFillTheFreeSlots(turns)

    const waitsInLine = turns.peekPendingItems().includes(slot)

    if (waitsInLine) {
      log.info({}, 'worker queued')
      changes.tell(slot.threadId)
    }

    await Promise.race([slot.started.promise, once(slot.signal, 'abort')])

    if (waitsInLine) {
      changes.tell(slot.threadId)
    }
  }

  const isQueued = (threadId: string) => {
    return turns.peekPendingItems().some((slot) => {
      return slot.threadId === threadId && !slot.signal.aborted
    })
  }

  return {
    open,
    waitForSlot,
    close,
    isBusy,
    isQueued,
    onQueueChange: changes.listen
  }
}

export type TurnQueue = ReturnType<typeof createTurnQueue>
