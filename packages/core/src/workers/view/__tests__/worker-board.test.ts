import { beforeAll, describe, expect, it } from 'vitest'
import type { Database } from '@workcell/postgres'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import { bash, TICKET_START } from '#/workers/__tests__/worker-fixtures.ts'
import {
  openWorkers,
  openWorkerTestbed,
  type OpenedWorkers,
  runFirstTurn
} from '#/workers/__tests__/worker-testbed.ts'
import type { WorkerView } from '#/workers/view/worker-view.ts'

const PULL_REQUEST = 'https://example.com/acme/app/pull/7'

const READ_OF_AN_ENTRY = 'read a session index entry'

const READS_OF_THE_UPDATE = 2

async function runTicketUntilTheBoardIsIdle(agent: OpenedWorkers) {
  const worker = await runFirstTurn(agent, TICKET_START)

  await expect
    .poll(() => {
      return agent.board.get(worker.threadId)?.phase
    })
    .toBe('idle')

  return worker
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
    const worker = await runFirstTurn(agent, TICKET_START)

    expect(turn.seen).toMatchObject([
      { threadId: worker.threadId, phase: 'model' }
    ])
    expect(turn.seen[0]?.turnUsd).toBeGreaterThan(0)
    expect(turn.seen[0]?.spentUsd).toBe(turn.seen[0]?.turnUsd)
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

  it('heals a row whose read failed with a read of every worker', async () => {
    const url = await createMigratedDatabase()
    const failure = failTheBoardRead()
    await using agent = await openWorkers(url, [{ text: 'On it.' }], {
      wrapDatabase: failure.wrap
    })
    const worker = await runTicketUntilTheBoardIsIdle(agent)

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
