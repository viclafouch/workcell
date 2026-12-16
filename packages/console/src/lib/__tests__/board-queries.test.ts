import { describe, expect, it } from 'vitest'
import { createCollection, createLiveQueryCollection } from '@tanstack/react-db'
import type { WorkerView } from '@workcell/core'
import {
  doneThreadIdsQuery,
  doneTotalsQuery,
  workersInProgressQuery
} from '#/lib/board-queries.ts'

const DONE_SHOWN = 2

const workerOf = (
  threadId: string,
  startedAt: number,
  facts: Partial<WorkerView> = {}
): WorkerView => {
  return {
    threadId,
    name: threadId,
    repository: 'acme/app',
    topic: threadId,
    startedAt,
    phase: 'idle',
    spentUsd: 1,
    waits: [],
    interventions: [],
    ...facts
  }
}

const finishedInOrder = (threadIds: readonly string[]) => {
  return threadIds.map((threadId, changedAt) => {
    return workerOf(threadId, 0, {
      phase: 'finished',
      outcome: { value: 'success', changedAt }
    })
  })
}

const startedInOrder = (rows: readonly [string, Partial<WorkerView>][]) => {
  return rows.map(([threadId, facts], startedAt) => {
    return workerOf(threadId, startedAt, facts)
  })
}

const workersOf = (rows: readonly WorkerView[]) => {
  return createCollection<WorkerView, string>({
    id: `workers-${crypto.randomUUID()}`,
    getKey: ({ threadId }) => {
      return threadId
    },
    startSync: true,
    sync: {
      sync: ({ begin, write, commit, markReady }) => {
        begin()

        for (const row of rows) {
          write({ type: 'insert', value: row })
        }

        void commit()
        markReady()
      }
    }
  })
}

const threadIdsOf = (rows: readonly { threadId: string }[]) => {
  return rows.map(({ threadId }) => {
    return threadId
  })
}

describe('the queries of the board', () => {
  it('puts a failed sandbox first, then a worker that waits for a person, then the running ones, newest first', async () => {
    const workers = workersOf([
      ...startedInOrder([
        ['thinking-old', { phase: 'model' }],
        ['thinking-new', { phase: 'tool' }],
        ['asks', { phase: 'waiting' }],
        [
          'failed',
          {
            sandboxFailure: { step: 'clone', cause: 'No network.', failedAt: 0 }
          }
        ],
        ['asleep', {}]
      ]),
      ...finishedInOrder(['done'])
    ])

    const inProgress = createLiveQueryCollection(
      workersInProgressQuery(workers)
    )

    expect(threadIdsOf(await inProgress.toArrayWhenReady())).toStrictEqual([
      'failed',
      'asks',
      'thinking-new',
      'thinking-old',
      'asleep'
    ])
  })

  it('shows the latest finished tasks up to its limit, and counts all of them', async () => {
    const ended = finishedInOrder(['first', 'second', 'third'])
    const workers = workersOf([...ended.toReversed(), workerOf('live', 0)])

    const done = createLiveQueryCollection(
      doneThreadIdsQuery(workers, DONE_SHOWN)
    )
    const totals = createLiveQueryCollection(doneTotalsQuery(workers))

    expect(threadIdsOf(await done.toArrayWhenReady())).toStrictEqual([
      'third',
      'second'
    ])
    expect(await totals.toArrayWhenReady()).toMatchObject([
      { count: ended.length, spentUsd: ended.length }
    ])
  })
})
