import { randomBytes } from 'node:crypto'
import type { AnyHarness, HarnessHost } from '@tanstack/ai-harness'
import { createHarnessHandler } from '@tanstack/ai-harness/server'
import {
  openConsole,
  type ConsoleBrandOptions,
  type ConsoleChat,
  type ConsoleLogger,
  type WorkerIdentity
} from '@workcell/console'
import type {
  openWorkcell,
  PullRequests,
  Tracker,
  WorkerBoard
} from '@workcell/core'
import type { HttpRoute } from './http-layer.ts'

const MEDIA_KEY_BYTES = 32

type Workcell = Awaited<ReturnType<typeof openWorkcell>>

export type ConsoleWorkcell = Pick<
  Workcell,
  | 'host'
  | 'harness'
  | 'viewWorkers'
  | 'viewWorker'
  | 'viewFinishedWorkers'
  | 'inspectWorkers'
  | 'readWorkerDiff'
  | 'listRecentFeedback'
  | 'finishedTaskDays'
> & {
  board: WorkerBoard
  workers: Pick<Workcell['workers'], 'capacity'>
  orchestrator?: { harness: AnyHarness }
}

export type ConsoleOptions = {
  brand?: ConsoleBrandOptions
  chats?: readonly ConsoleChat[]
  workerIdentities?: readonly WorkerIdentity[]
  tracker?: Tracker
  pullRequests?: PullRequests
  traceUrl?: (threadId: string) => string
}

type ConsoleRouteParams = ConsoleOptions & {
  workcell: ConsoleWorkcell
  logger: ConsoleLogger
}

const handlerOf = (host: HarnessHost, harness: AnyHarness) => {
  return createHarnessHandler({
    host,
    harness,
    media: { secret: randomBytes(MEDIA_KEY_BYTES).toString('hex') }
  })
}

type ConsoleRoute = HttpRoute &
  Pick<Awaited<ReturnType<typeof openConsole>>, 'mcpApp'>

export async function consoleRoute({
  workcell,
  ...options
}: ConsoleRouteParams): Promise<ConsoleRoute> {
  const { fetch, mcpApp } = await openConsole({
    ...options,
    harness: {
      worker: handlerOf(workcell.host, workcell.harness),
      orchestrator:
        workcell.orchestrator === undefined
          ? undefined
          : handlerOf(workcell.host, workcell.orchestrator.harness)
    },
    workers: {
      capacity: workcell.workers.capacity,
      finishedDays: workcell.finishedTaskDays,
      board: () => {
        return workcell.board
      },
      view: workcell.viewWorkers,
      find: workcell.viewWorker,
      finished: workcell.viewFinishedWorkers,
      inspect: workcell.inspectWorkers,
      diff: workcell.readWorkerDiff
    },
    feedback: { recent: workcell.listRecentFeedback }
  })

  return { path: '/', fetch, mcpApp }
}
