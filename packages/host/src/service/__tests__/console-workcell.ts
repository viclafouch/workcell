import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'
import {
  workcellAccess,
  type FeedbackReport,
  type WorkerView
} from '@workcell/core'
import { createLogger } from '#/logger.ts'
import type { ConsoleWorkcell } from '#/service/console.ts'

export const WORKER_VIEW: WorkerView = {
  threadId: 'live-thread',
  name: 'Alpha',
  repository: 'acme/app',
  topic: 'TASK-7',
  startedAt: 0,
  phase: 'tool',
  command: 'pnpm test',
  turnUsd: 0.4,
  spentUsd: 1.5,
  budgetUsd: 5,
  branch: 'task-7-fix',
  pullRequest: 'https://example.com/acme/app/pull/7',
  waits: [],
  interventions: []
}

export const silentLogger = createLogger({ level: 'silent' })

type TestConsoleWorkcellParams = {
  viewWorkers?: () => Promise<WorkerView[]>
  feedback?: FeedbackReport[]
}

async function shownWorkers(viewWorkers: () => Promise<WorkerView[]>) {
  try {
    return await viewWorkers()
  } catch {
    return []
  }
}

export async function testConsoleWorkcell({
  viewWorkers = async () => {
    return [WORKER_VIEW]
  },
  feedback = []
}: TestConsoleWorkcellParams = {}) {
  const host = createHarnessHost({
    persistence: memoryPersistence(),
    access: workcellAccess({ starterIds: [] })
  })
  const harness = defineHarness({
    name: 'test/orchestrator',
    adapter: fakeText()
  })
  const workcell: ConsoleWorkcell = {
    host,
    harness,
    workers: { capacity: 2 },
    board: createCollection(
      localOnlyCollectionOptions({
        getKey: ({ threadId }: WorkerView) => {
          return threadId
        },
        initialData: await shownWorkers(viewWorkers)
      })
    ),
    orchestrator: { harness },
    viewWorkers,
    viewWorker: async (threadId) => {
      const workers = await viewWorkers()

      return (
        workers.find((worker) => {
          return worker.threadId === threadId
        }) ?? null
      )
    },
    viewFinishedWorkers: viewWorkers,
    finishedTaskDays: 7,
    inspectWorkers: viewWorkers,
    readWorkerDiff: async () => {
      return null
    },
    listRecentFeedback: async () => {
      return feedback
    }
  }

  return {
    workcell,
    [Symbol.asyncDispose]: async () => {
      await host.close()
    }
  }
}
