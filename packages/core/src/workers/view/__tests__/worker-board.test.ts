import { beforeAll, describe, expect, it } from 'vitest'
import type { Database } from '@workcell/postgres'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import {
  bash,
  holdTwoTurns,
  TICKET_START,
  TWO_NAMES
} from '#/workers/__tests__/worker-fixtures.ts'
import {
  openWorkers,
  openWorkerTestbed,
  type OpenedWorkers
} from '#/workers/__tests__/worker-testbed.ts'
import type { WorkerView } from '#/workers/view/worker-view.ts'

const PULL_REQUEST = 'https://example.com/acme/app/pull/7'

const DAYS_PAST_THE_WINDOW = 8

const READ_OF_AN_ENTRY = 'read a session index entry'

const READS_OF_THE_UPDATE = 2

function countQueries() {
  let queries = 0

  return {
    count: () => {
      return queries
    },
    wrap: (database: Database): Database => {
      return {
        ...database,
        query: (...args) => {
          queries += 1

          return database.query(...args)
        },
        transaction: (...args) => {
          queries += 1

          return database.transaction(...args)
        }
      }
    }
  }
}

function failTheBoardRead() {
  let readsBeforeTheFailure: number | null = null

  return {
    armAfter: (reads: number) => {
      readsBeforeTheFailure = reads
    },
    wrap: (database: Database): Database => {
      return {
        ...database,
        query: async (name, text, values) => {
          if (readsBeforeTheFailure !== null && name === READ_OF_AN_ENTRY) {
            readsBeforeTheFailure -= 1

            if (readsBeforeTheFailure < 0) {
              readsBeforeTheFailure = null

              throw new Error('The database dropped the connection.')
            }
          }

          return database.query(name, text, values)
        }
      }
    }
  }
}

function boardRowsDuringTheTurn() {
  const seen: (WorkerView | undefined)[] = []
  let agent: OpenedWorkers | undefined

  return {
    seen,
    watch: (opened: OpenedWorkers) => {
      agent = opened
    },
    see: () => {
      seen.push(agent?.board.toArray[0])
    }
  }
}

describe('the board of the workers', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('shows each worker from memory, so a page that opens the board reads no database', async () => {
    const url = await createMigratedDatabase()
    const queries = countQueries()
    await using agent = await openWorkers(url, [{ text: 'On it.' }], {
      wrapDatabase: queries.wrap
    })
    const worker = await agent.workers.startWorker(TICKET_START)
    await worker.firstTurn

    await expect
      .poll(() => {
        return agent.board.get(worker.threadId)?.phase
      })
      .toBe('idle')

    const queriesBeforeTheRead = queries.count()
    const shown: WorkerView[] = []
    const subscription = agent.board.subscribeChanges(
      (changes) => {
        shown.push(
          ...changes.map(({ value }) => {
            return value
          })
        )
      },
      { includeInitialState: true }
    )
    subscription.unsubscribe()

    expect(shown).toMatchObject([
      { threadId: worker.threadId, name: 'Alpha', topic: 'TASK-7' }
    ])
    expect(queries.count()).toBe(queriesBeforeTheRead)
  })

  it('shows the spend and the command of a running turn before the turn ends, with no status change', async () => {
    const url = await createMigratedDatabase()
    const turn = boardRowsDuringTheTurn()
    await using agent = await openWorkers(url, [
      bash('git init --quiet'),
      () => {
        turn.see()

        return { text: 'Done.' }
      }
    ])
    turn.watch(agent)
    const worker = await agent.workers.startWorker(TICKET_START)
    await worker.firstTurn

    expect(turn.seen).toMatchObject([
      { threadId: worker.threadId, phase: 'model' }
    ])
    expect(turn.seen[0]?.turnUsd).toBeGreaterThan(0)
    expect(turn.seen[0]?.spentUsd).toBe(turn.seen[0]?.turnUsd)
  })

  it('shows a pull request on its worker as soon as the host records it', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'On it.' }])
    const worker = await agent.workers.startWorker(TICKET_START)
    await worker.firstTurn

    await agent.workers.updateWorker({
      threadId: worker.threadId,
      metadata: { pullRequest: PULL_REQUEST }
    })

    await expect
      .poll(() => {
        return agent.board.get(worker.threadId)?.pullRequest
      })
      .toBe(PULL_REQUEST)
  })

  it('opens on each worker as it was after a host restart', async () => {
    const url = await createMigratedDatabase()
    const first = await openWorkers(url, [{ text: 'On it.' }])
    const worker = await first.workers.startWorker(TICKET_START)
    await worker.firstTurn
    await first.workers.updateWorker({
      threadId: worker.threadId,
      metadata: { pullRequest: PULL_REQUEST }
    })
    await first.crash()

    await using restarted = await openWorkers(url, [])

    await expect
      .poll(() => {
        return restarted.board.get(worker.threadId)
      })
      .toMatchObject({
        name: 'Alpha',
        phase: 'idle',
        pullRequest: PULL_REQUEST
      })
  })

  it('drops a task once it ended before the window of finished tasks', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'On it.' }])
    const worker = await agent.workers.startWorker(TICKET_START)
    await worker.firstTurn
    await agent.workers.finishWorker({
      threadId: worker.threadId,
      report: 'Merged.',
      outcome: { value: 'success' }
    })

    await expect
      .poll(() => {
        return agent.board.get(worker.threadId)?.phase
      })
      .toBe('finished')

    await agent.workers.updateWorker({
      threadId: worker.threadId,
      metadata: {
        outcome: {
          value: 'success',
          costUsd: 0,
          changedAt: Temporal.Now.zonedDateTimeISO('UTC').subtract({
            days: DAYS_PAST_THE_WINDOW
          }).epochMilliseconds
        }
      }
    })

    await expect
      .poll(() => {
        return agent.board.has(worker.threadId)
      })
      .toBe(false)
  })

  it('shows a worker that waits for its turn once its sandbox is ready', async () => {
    const url = await createMigratedDatabase()
    const released = Promise.withResolvers<null>()
    await using agent = await openWorkers(
      url,
      [...holdTwoTurns(released.promise), { text: 'Done.' }],
      { workerNames: TWO_NAMES, maxRunningTurns: 1 }
    )
    const running = await agent.workers.startWorker(TICKET_START)

    await expect
      .poll(() => {
        return agent.board.get(running.threadId)?.phase
      })
      .toBe('model')

    const waiting = await agent.workers.startWorker({
      ...TICKET_START,
      subject: 'TASK-8',
      inputId: 'TASK-8'
    })

    await expect
      .poll(() => {
        return agent.board.get(waiting.threadId)?.phase
      })
      .toBe('queued')

    released.resolve(null)
    await Promise.all([running.firstTurn, waiting.firstTurn])
  })

  it('heals a row whose read failed with a read of every worker', async () => {
    const url = await createMigratedDatabase()
    const failure = failTheBoardRead()
    await using agent = await openWorkers(url, [{ text: 'On it.' }], {
      wrapDatabase: failure.wrap
    })
    const worker = await agent.workers.startWorker(TICKET_START)
    await worker.firstTurn

    await expect
      .poll(() => {
        return agent.board.get(worker.threadId)?.phase
      })
      .toBe('idle')

    const updating = agent.workers.updateWorker({
      threadId: worker.threadId,
      metadata: { pullRequest: PULL_REQUEST }
    })
    failure.armAfter(READS_OF_THE_UPDATE)
    await updating

    await expect
      .poll(() => {
        return agent.board.get(worker.threadId)?.pullRequest
      })
      .toBe(PULL_REQUEST)
  })
})
