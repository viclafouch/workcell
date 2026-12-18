import { setTimeout as sleep } from 'node:timers/promises'
import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import { title } from '@tanstack/ai-harness/plugins'
import { createHarnessHandler } from '@tanstack/ai-harness/server'
import { memoryPersistence } from '@tanstack/ai-persistence'
import {
  fakeText,
  type FakeResponse,
  type FakeResponseStep
} from '@tanstack/ai/testing'
import {
  createCollection,
  localOnlyCollectionOptions
} from '@tanstack/react-db'
import { getCookie } from '@tanstack/react-start/server'
import type { QueueRow, TicketDetails, WorkerView } from '@workcell/core'
import { createLiveRows } from '@workcell/core/live'
import {
  createHostFreeSandbox,
  defineTestWorker,
  SILENT_HOST_LOGGER,
  TEST_STARTER
} from '@workcell/core/testing'
import { DEFAULT_BRAND_NAME } from '#/constants/brand.ts'
import type { ConsoleContext } from './console-context.ts'
import {
  FIXTURE_DATASET_COOKIE,
  fixtureDataOf,
  matchIsFixtureDataset,
  type FixtureDataset
} from './fixture-datasets.ts'
import { fixtureHistoryOf } from './fixture-history.ts'
import {
  FIXTURE_CAPACITY,
  FIXTURE_CHAT,
  FIXTURE_CODE_HOST_MARK,
  FIXTURE_DIFF,
  FIXTURE_FEEDBACK,
  FIXTURE_FINISHED_DAYS,
  FIXTURE_PULL_REQUESTS,
  FIXTURE_QUEUE,
  FIXTURE_TICKETS,
  FIXTURE_TRACKER,
  FIXTURE_TRACKER_MARK,
  FIXTURE_WORKERS,
  LIVE_FIXTURE_THREAD,
  MERGED_FIXTURE_THREAD,
  ORCHESTRATOR_FIXTURE_THREAD
} from './fixtures.ts'
import { STDERR_LOGGER } from './stderr-logger.ts'

const STEP_PAUSE_MS = 1200

const SPEND_OF_A_STEP_USD = 0.06

const TOKENS_PER_SECOND = 40

const paced = (step: FakeResponse): FakeResponseStep => {
  return async () => {
    await sleep(STEP_PAUSE_MS)

    return step
  }
}

const WORKER_TURN: FakeResponseStep[] = [
  paced({
    thinking: 'The sign-in page drops the page the visitor asked for.',
    toolCalls: [
      {
        name: 'todo_write',
        input: {
          todos: [
            { text: 'Read how the sign-in page redirects', status: 'done' },
            {
              text: 'Keep the requested path through sign-in',
              status: 'in_progress'
            },
            { text: 'Run the auth tests', status: 'pending' }
          ]
        }
      }
    ]
  }),
  paced({
    toolCalls: [
      {
        name: 'write_file',
        input: {
          path: 'src/auth/redirect.ts',
          content:
            "export const afterSignIn = (requested: string | null) => {\n  if (requested === null || !requested.startsWith('/')) {\n    return '/'\n  }\n\n  return requested\n}\n"
        }
      }
    ]
  }),
  paced({
    toolCalls: [{ name: 'bash', input: { command: 'ls src/auth' } }]
  }),
  paced({
    text: 'The sign-in page now sends the visitor back to the page they asked for, and refuses any path that leaves the site.'
  })
]

const ORCHESTRATOR_THREAD_TITLE = 'What runs this morning'

const ORCHESTRATOR_TURN: FakeResponseStep[] = [
  {
    text: 'Three workers run now. Bravo waits for your answer on a command it wants to run.'
  }
]

const DEMO_DATA = {
  workers: FIXTURE_WORKERS,
  tickets: FIXTURE_TICKETS,
  pullRequests: FIXTURE_PULL_REQUESTS
}

const fixtureDataset = () => {
  const dataset = getCookie(FIXTURE_DATASET_COOKIE)

  return matchIsFixtureDataset(dataset) ? dataset : 'demo'
}

const fixtureData = () => {
  return fixtureDataOf(fixtureDataset(), {
    demo: DEMO_DATA,
    liveThread: LIVE_FIXTURE_THREAD,
    mergedThread: MERGED_FIXTURE_THREAD
  })
}

const createFixtureBoard = (dataset: FixtureDataset) => {
  return createCollection(
    localOnlyCollectionOptions({
      id: `fixture/${dataset}/workers`,
      getKey: ({ threadId }: WorkerView) => {
        return threadId
      },
      initialData: [
        ...fixtureDataOf(dataset, {
          demo: DEMO_DATA,
          liveThread: LIVE_FIXTURE_THREAD,
          mergedThread: MERGED_FIXTURE_THREAD
        }).workers,
        ...fixtureHistoryOf(dataset, 0)
      ]
    })
  )
}

const fixtureBoards = new Map<
  FixtureDataset,
  ReturnType<typeof createFixtureBoard>
>()

const fixtureBoardOf = (dataset: FixtureDataset) => {
  const board = fixtureBoards.get(dataset) ?? createFixtureBoard(dataset)
  fixtureBoards.set(dataset, board)

  return board
}

const fixtureBoard = () => {
  return fixtureBoardOf(fixtureDataset())
}

const spendOnTheLiveThread = (step: FakeResponseStep): FakeResponseStep => {
  return async (call) => {
    const response = typeof step === 'function' ? await step(call) : step
    const board = fixtureBoardOf('demo')

    if (board.has(LIVE_FIXTURE_THREAD)) {
      board.update(LIVE_FIXTURE_THREAD, (worker) => {
        worker.spentUsd += SPEND_OF_A_STEP_USD
        worker.phase = 'toolCalls' in response ? 'tool' : 'idle'
        worker.command = undefined
      })
    }

    return response
  }
}

export const createFixtureContext = async (): Promise<ConsoleContext> => {
  const fixtureQueue = createLiveRows<QueueRow>({
    id: 'fixture/queue',
    getKey: ({ key }) => {
      return key
    }
  })
  fixtureQueue.replace(
    FIXTURE_QUEUE.map((ticket, place) => {
      return { ...ticket, place }
    })
  )
  const fixtureTickets = createLiveRows<TicketDetails>({
    id: 'fixture/tickets',
    getKey: ({ key }) => {
      return key
    }
  })
  fixtureTickets.replace([...FIXTURE_TICKETS.values()])
  const host = createHarnessHost({
    persistence: memoryPersistence(),
    logger: SILENT_HOST_LOGGER
  })
  const workerModel = fakeText({ tokensPerSecond: TOKENS_PER_SECOND })
  workerModel.setResponses(WORKER_TURN.map(spendOnTheLiveThread))
  const orchestratorModel = fakeText({ tokensPerSecond: TOKENS_PER_SECOND })
  orchestratorModel.setResponses(ORCHESTRATOR_TURN)
  const hostFree = await createHostFreeSandbox()
  const worker = defineTestWorker({ host, model: workerModel, hostFree })
  const titleModel = fakeText()
  titleModel.setResponses([{ text: ORCHESTRATOR_THREAD_TITLE }])
  const orchestrator = defineHarness({
    name: 'workcell/orchestrator-fixture',
    adapter: orchestratorModel,
    plugins: () => {
      return [title({ adapter: titleModel })]
    }
  })
  const workerSession = await host.open(worker, {
    threadId: LIVE_FIXTURE_THREAD,
    user: TEST_STARTER
  })
  await workerSession.setPluginSetting({ key: 'mode', value: 'bypass' })
  const orchestratorSession = await host.open(orchestrator, {
    threadId: ORCHESTRATOR_FIXTURE_THREAD,
    user: TEST_STARTER
  })
  let turnStart: Promise<unknown> | null = null
  const startTurnOnFirstWatch = async (request: Request) => {
    const isAboutTheLiveThread =
      new URL(request.url).searchParams.get('threadId') === LIVE_FIXTURE_THREAD

    if (isAboutTheLiveThread) {
      turnStart ??= workerSession.send(
        'Send a signed-out visitor back to the page they asked for.'
      ).receipt
      await turnStart
    }
  }
  void orchestratorSession.send('What runs now?')
  const openAccess = { user: TEST_STARTER }
  const workerHandler = createHarnessHandler({
    host,
    harness: worker,
    openAccess
  })
  const orchestratorHandler = createHarnessHandler({
    host,
    harness: orchestrator,
    openAccess
  })

  return {
    brand: { name: DEFAULT_BRAND_NAME },
    chats: [FIXTURE_CHAT],
    logger: STDERR_LOGGER,
    harness: {
      worker: async (request) => {
        await startTurnOnFirstWatch(request)

        return workerHandler(request)
      },
      orchestrator: async (request) => {
        return orchestratorHandler(request)
      }
    },
    workers: {
      capacity: FIXTURE_CAPACITY,
      finishedDays: FIXTURE_FINISHED_DAYS,
      board: fixtureBoard,
      view: async () => {
        return fixtureData().workers
      },
      find: async (threadId) => {
        return (
          [
            ...fixtureData().workers,
            ...fixtureHistoryOf(fixtureDataset(), 0)
          ].find((candidate) => {
            return candidate.threadId === threadId
          }) ?? null
        )
      },
      finished: async (since) => {
        return fixtureHistoryOf(fixtureDataset(), since.epochMilliseconds)
      },
      inspect: async () => {
        return fixtureData().workers
      },
      diff: async (threadId) => {
        return threadId === LIVE_FIXTURE_THREAD ? FIXTURE_DIFF : null
      }
    },
    feedback: {
      recent: () => {
        return FIXTURE_FEEDBACK
      }
    },
    tracker: {
      name: FIXTURE_TRACKER,
      mark: FIXTURE_TRACKER_MARK,
      queue: fixtureQueue.live,
      tickets: fixtureTickets.live,
      ticket: async (key) => {
        return fixtureData().tickets.get(key) ?? null
      }
    },
    pullRequests: {
      mark: FIXTURE_CODE_HOST_MARK,
      read: async (url) => {
        return fixtureData().pullRequests.get(url) ?? null
      },
      diff: async (url) => {
        return fixtureData().pullRequests.has(url) ? FIXTURE_DIFF : null
      },
      repositoryUrl: (repository) => {
        return `https://github.com/${repository}`
      },
      branchUrl: ({ repository, branch }) => {
        return `https://github.com/${repository}/tree/${branch}`
      }
    },
    traceUrl: (threadId) => {
      return `http://127.0.0.1:6006/projects?thread=${threadId}`
    }
  }
}
