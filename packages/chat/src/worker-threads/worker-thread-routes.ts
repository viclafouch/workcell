import type {
  LiveWorker,
  MessageWorkerParams,
  StopWorkerParams,
  WorkerApproval
} from '@workcell/core'
import type {
  ApprovalClick,
  ThreadRoute
} from '#/connection/chat-connection.ts'
import type { LogLine } from '#/connection/chat-logger.ts'
import type { ChatSurface } from '#/connection/chat-surface.ts'
import type { ChatLines } from '#/prompts/chat.ts'
import { decidedCard } from './worker-thread-cards.ts'
import { threadOf } from './worker-thread-metadata.ts'
import type { ThreadStatus } from './worker-thread-status.ts'

const TURN_STATUSES = new Set<LiveWorker['liveStatus']>(['queued', 'running'])

export type WorkerLog = { info: LogLine; error: LogLine }

export type WorkerThreadRoutesOptions = {
  liveWorkers: () => LiveWorker[]
  workers: {
    messageWorker: (message: MessageWorkerParams) => Promise<void>
    answerApproval: (approval: WorkerApproval) => Promise<boolean>
    stopWorker: (stop: StopWorkerParams) => Promise<boolean>
  }
}

type ClickAnswerOptions = {
  surface: ChatSurface
  workers: Pick<WorkerThreadRoutesOptions['workers'], 'answerApproval'>
  threadId: string
  workerThreadId: string
  log: WorkerLog
  lines: ChatLines
}

async function answerClick(
  {
    surface,
    workers,
    threadId,
    workerThreadId,
    log,
    lines
  }: ClickAnswerOptions,
  { user, waitId, answer, messageId, asked, tell }: ApprovalClick
) {
  const isAnswered = await workers.answerApproval({
    threadId,
    waitId,
    approver: { id: user },
    answer
  })

  if (!isAnswered) {
    log.info({ user, waitId }, 'an approval already settled')
    await tell(lines.settledApproval)

    return
  }

  log.info({ user, waitId, answer }, 'approval answered')
  await surface.edit({
    threadId: workerThreadId,
    messageId,
    message: decidedCard({
      asked,
      answer,
      approver: surface.mention(workerThreadId, user),
      lines
    })
  })
}

type RouteOfThreadParams = WorkerThreadRoutesOptions & {
  chatThreadId: string
  surface: ChatSurface
  status: ThreadStatus
  allowedStarters: readonly string[]
  logger: { child: (bindings: Record<string, unknown>) => WorkerLog }
  lines: ChatLines
}

export function routeOfThread({
  chatThreadId,
  liveWorkers,
  workers,
  surface,
  status,
  allowedStarters,
  logger,
  lines
}: RouteOfThreadParams): ThreadRoute | undefined {
  const worker = liveWorkers().find((live) => {
    return threadOf(live) === chatThreadId
  })

  if (worker === undefined) {
    return undefined
  }

  const { threadId, name } = worker
  const log = logger.child({ module: 'chat', threadId, worker: name })

  const ignoresColleague = (user: string) => {
    const isColleague = !allowedStarters.includes(user)

    if (isColleague) {
      log.info({ user }, 'a colleague in a worker thread left alone')
    }

    return isColleague
  }

  return {
    reply: async ({ user, text, files, inputId }) => {
      if (ignoresColleague(user)) {
        return
      }

      if (!TURN_STATUSES.has(worker.liveStatus)) {
        await status.showLine(chatThreadId, lines.readingStatus, name)
      }

      try {
        await workers.messageWorker({
          threadId,
          sender: { id: user },
          inputId,
          message: text,
          files
        })
      } catch (error) {
        await status.showLive(chatThreadId, worker)
        throw error
      }
    },
    approve: async (click) => {
      if (ignoresColleague(click.user)) {
        return
      }

      await answerClick(
        {
          surface,
          workers,
          threadId,
          workerThreadId: chatThreadId,
          log,
          lines
        },
        click
      )
    },
    stop: async (user) => {
      if (ignoresColleague(user)) {
        return
      }

      const stopped = await workers.stopWorker({
        threadId,
        user: { id: user }
      })

      if (!stopped) {
        await status.showLive(chatThreadId, worker)
      }
    }
  }
}
