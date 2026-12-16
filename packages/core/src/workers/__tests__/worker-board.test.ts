import { beforeAll, describe, expect, it } from 'vitest'
import type { Database } from '#/store/database.ts'
import { createMigratedDatabase } from '#/testing/test-database.ts'
import type { WorkerView } from '#/workers/worker-view.ts'
import { bash, TICKET_START } from './worker-fixtures.ts'
import {
  openWorkers,
  openWorkerTestbed,
  type OpenedWorkers
} from './worker-testbed.ts'

const PULL_REQUEST = 'https://example.com/acme/app/pull/7'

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
})
