import type { ChatMiddleware } from '@tanstack/ai'
import {
  SHUTDOWN_REASON,
  type HarnessRunContext,
  type PluginSetupContext
} from '@tanstack/ai-harness'
import type { WorkerMetadata } from '#/session/metadata.ts'
import type { NamedWorker, WorkerLog } from '#/workers/named-worker.ts'
import type { WorkerSandbox } from '#/workers/sandbox/worker-sandbox.ts'
import { FINISH_TASK } from './finish-task.ts'
import type { TurnQueue, TurnSlot } from './turn-queue.ts'

type CreateWorkerTurnParams = {
  session: PluginSetupContext<WorkerMetadata>['session']
  turnQueue: TurnQueue
  saveSandbox: WorkerSandbox['save']
  logOf: (worker: NamedWorker) => WorkerLog
  onIdle: (worker: NamedWorker) => void
}

type TurnState = {
  worker: NamedWorker
  metadata: WorkerMetadata | null
  slot: TurnSlot | null
  isFinished: boolean
}

export function createWorkerTurn({
  session,
  turnQueue,
  saveSandbox,
  logOf,
  onIdle
}: CreateWorkerTurnParams) {
  const { threadId } = session
  const state: TurnState = {
    worker: { threadId },
    metadata: null,
    slot: null,
    isFinished: false
  }

  const readMetadata = async () => {
    const entry = await session.indexEntry()
    state.metadata = entry?.metadata ?? null
    state.worker = { threadId, name: state.metadata?.name }
  }

  const saveChanges = async () => {
    const branch = await saveSandbox(state.worker)
    const { metadata } = state

    if (metadata === null || branch === null || branch === metadata.branch) {
      return
    }

    const entry = await session.updateIndexEntry((current) => {
      return { metadata: { ...(current.metadata ?? metadata), branch } }
    })
    state.metadata = entry?.metadata ?? null
  }

  const end = async ({ isShutdown = false } = {}) => {
    const { slot } = state

    if (slot === null) {
      return
    }

    state.slot = null

    if (!state.isFinished) {
      await saveChanges()
    }

    turnQueue.close(slot)

    if (state.isFinished || isShutdown) {
      return
    }

    logOf(state.worker).info({}, 'worker idle')
    onIdle(state.worker)
  }

  const slots: ChatMiddleware<HarnessRunContext> = {
    name: 'workcell/worker-turn-slots',
    onStart: async ({ context }) => {
      const slot = turnQueue.open(threadId, context.run.signal)
      state.isFinished = false
      state.slot = slot
      await turnQueue.waitForSlot(slot, logOf(state.worker))
      logOf(state.worker).info({}, 'worker running')
    },
    onAfterToolCall: (_ctx, { toolName, ok }) => {
      if (toolName === FINISH_TASK && ok) {
        state.isFinished = true
      }
    },
    onShouldContinue: () => {
      return !state.isFinished
    },
    onFinish: async () => {
      await end()
    },
    onAbort: async (_ctx, { reason }) => {
      await end({ isShutdown: reason === SHUTDOWN_REASON })
    },
    onError: async () => {
      await end()
    }
  }

  return {
    worker: () => {
      return state.worker
    },
    metadata: () => {
      return state.metadata
    },
    readMetadata,
    saveChanges,
    slots
  }
}
