import type { AgentSessionStatus } from 'chat'
import { AsyncQueuer } from '@tanstack/pacer'
import {
  isPastItsUsualLength,
  runningSetupStepOf,
  type LiveWorker,
  type SandboxSetupState,
  type SandboxSetupStepState
} from '@workcell/core'
import type { LogLine } from '#/connection/chat-logger.ts'
import type { ChatIdentity, ChatSurface } from '#/connection/chat-surface.ts'
import type { ChatLines } from '#/prompts/chat.ts'

const STATUS_LINE_RENEWAL_MS = 60_000

const SESSION_STATUS = {
  queued: 'processing',
  running: 'processing',
  waiting: 'suspended',
  idle: 'active'
} as const satisfies Record<LiveWorker['liveStatus'], AgentSessionStatus>

const WAITING_SETUP_STEPS = new Set<SandboxSetupStepState['step']>([
  'prebuild',
  'create',
  'clone',
  'setup',
  'restore'
])

type StatusChange = () => Promise<void>

type SetupRenewal = {
  timer: ReturnType<typeof setInterval>
  renewing: Promise<void>
  running: SandboxSetupStepState
}

type WorkerThread = { threadId: string; worker: string }

type FollowSetupEventsParams = {
  listen: (handler: (setup: SandboxSetupState) => void) => void
  readWorkerThread: () => Promise<WorkerThread | undefined>
  safely: (what: string, work: () => Promise<void>) => Promise<void>
}

type CreateThreadStatusParams = {
  surface: ChatSurface
  identityOf: (worker: string) => ChatIdentity
  lines: Pick<ChatLines, 'setupStatus' | 'queuedName'>
  logger: { child: (bindings: Record<string, unknown>) => { error: LogLine } }
}

export function createThreadStatus({
  surface,
  identityOf,
  lines,
  logger
}: CreateThreadStatusParams) {
  const shownLines = new Set<string>()
  const setupRenewals = new Map<string, SetupRenewal>()
  const changeQueues = new Map<string, AsyncQueuer<StatusChange>>()

  const changeQueueOf = (threadId: string) => {
    return changeQueues.getOrInsertComputed(threadId, () => {
      return new AsyncQueuer<StatusChange>(async (change) => {
        await change()
      })
    })
  }

  const inOrder = (threadId: string, change: StatusChange) => {
    const done = Promise.withResolvers<null>()
    changeQueueOf(threadId).addItem(async () => {
      try {
        await change()
        done.resolve(null)
      } catch (error) {
        done.reject(error)
      }
    })

    return done.promise
  }

  const showLine = async (threadId: string, line: string, worker: string) => {
    const identity = identityOf(worker)
    shownLines.add(threadId)
    await surface.setStatus(threadId, 'active', identity)
    await surface.setStatusLine(threadId, line, identity)
  }

  const clearLine = async (threadId: string) => {
    const renewal = setupRenewals.get(threadId)
    setupRenewals.delete(threadId)

    if (renewal !== undefined) {
      clearInterval(renewal.timer)
      await renewal.renewing
    }

    if (shownLines.delete(threadId)) {
      await surface.setStatusLine(threadId, '')
    }
  }

  const showLive = async (
    threadId: string,
    { name, liveStatus }: LiveWorker
  ) => {
    if (liveStatus === 'running' && setupRenewals.has(threadId)) {
      return
    }

    await clearLine(threadId)
    const identity = identityOf(name)
    await surface.setStatus(
      threadId,
      SESSION_STATUS[liveStatus],
      liveStatus === 'queued'
        ? { ...identity, name: lines.queuedName(name) }
        : identity
    )
  }

  const close = async (threadId: string, identity: ChatIdentity) => {
    await clearLine(threadId)
    await surface.setStatus(threadId, 'closed', identity)
  }

  const setupLineOf = (running: SandboxSetupStepState) => {
    const now = Date.now()

    return lines.setupStatus({
      step: running.step,
      elapsedMs: now - running.startedAt,
      isPastUsualLength: isPastItsUsualLength(running, now)
    })
  }

  const renewSetupLine = async (
    threadId: string,
    worker: string,
    running: SandboxSetupStepState
  ) => {
    try {
      await surface.setStatusLine(
        threadId,
        setupLineOf(running),
        identityOf(worker)
      )
    } catch (error) {
      logger
        .child({ module: 'chat', threadId, worker })
        .error({ error }, 'setup status not renewed')
    }
  }

  const showSetup = async (
    threadId: string,
    worker: string,
    running: SandboxSetupStepState
  ) => {
    const shown = setupRenewals.get(threadId)

    if (shown !== undefined) {
      const isNewStep = setupLineOf(shown.running) !== setupLineOf(running)
      shown.running = running

      if (isNewStep) {
        await renewSetupLine(threadId, worker, running)
      }

      return
    }

    const renewal: SetupRenewal = {
      timer: setInterval(() => {
        renewal.renewing = renewSetupLine(threadId, worker, renewal.running)
      }, STATUS_LINE_RENEWAL_MS).unref(),
      renewing: Promise.resolve(),
      running
    }
    setupRenewals.set(threadId, renewal)
    await showLine(threadId, setupLineOf(running), worker)
  }

  const endSetup = async (threadId: string, worker: string) => {
    if (!setupRenewals.has(threadId)) {
      return
    }

    await clearLine(threadId)
    await surface.setStatus(threadId, 'processing', identityOf(worker))
  }

  const followSetup = async (
    setup: SandboxSetupState,
    threadId: string,
    worker: string
  ) => {
    if (setup.endedAt !== undefined) {
      await endSetup(threadId, worker)

      return
    }

    const running = runningSetupStepOf(setup)

    if (
      running !== undefined &&
      (WAITING_SETUP_STEPS.has(running.step) || setupRenewals.has(threadId))
    ) {
      await showSetup(threadId, worker, running)
    }
  }

  const followSetupEvents = ({
    listen,
    readWorkerThread,
    safely
  }: FollowSetupEventsParams) => {
    const setupEvents = new AsyncQueuer(async (event: SandboxSetupState) => {
      await safely('setup status', async () => {
        const workerThread = await readWorkerThread()

        if (workerThread !== undefined) {
          const { threadId, worker } = workerThread
          await inOrder(threadId, () => {
            return followSetup(event, threadId, worker)
          })
        }
      })
    })
    listen((event) => {
      setupEvents.addItem(event)
    })
  }

  return {
    followSetupEvents,
    showLine: async (threadId: string, line: string, worker: string) => {
      await inOrder(threadId, () => {
        return showLine(threadId, line, worker)
      })
    },
    showLive: async (threadId: string, worker: LiveWorker) => {
      await inOrder(threadId, () => {
        return showLive(threadId, worker)
      })
    },
    close: async (threadId: string, identity: ChatIdentity) => {
      await inOrder(threadId, () => {
        return close(threadId, identity)
      })
      changeQueues.delete(threadId)
    }
  }
}

export type ThreadStatus = ReturnType<typeof createThreadStatus>
