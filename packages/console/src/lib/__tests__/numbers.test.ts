import { describe, expect, it } from 'vitest'
import type { WorkerView } from '@workcell/core'
import {
  byModel,
  formatDuration,
  formatStepDuration,
  outcomesPerWeek,
  summarize
} from '#/lib/numbers.ts'

const HOUR_MS = 3_600_000

const DAY_MS = 86_400_000

const WEEK_MS = 604_800_000

const MONDAY = new Date('2026-11-23T00:00:00')

const MONDAY_NOON = new Date('2026-11-23T12:00:00').getTime()

const NINETEEN_DAYS_TWO_HOURS = 1_648_800_000

const FORTY_TWO_MINUTES = 2_520_000

const UNDER_A_SECOND = 700
const FORTY_SECONDS = 40_400

const THREE_MINUTES_TWELVE = 192_000

type TaskParams = {
  threadId: string
  outcome: NonNullable<WorkerView['outcome']>['value']
  spentUsd: number
  hours: number
  endedAt?: number
  interventions?: number
  pullRequest?: boolean
  model?: string
}

const taskOf = ({
  threadId,
  outcome,
  spentUsd,
  hours,
  endedAt = MONDAY_NOON,
  interventions = 0,
  pullRequest = true,
  model
}: TaskParams): WorkerView => {
  return {
    threadId,
    name: 'Alpha',
    repository: 'acme/app',
    model,
    topic: 'TASK-7',
    startedAt: endedAt - hours * HOUR_MS,
    phase: 'finished',
    spentUsd,
    pullRequest: pullRequest
      ? `https://example.com/acme/app/pull/${threadId}`
      : undefined,
    waits: [],
    outcome: { value: outcome, changedAt: endedAt },
    interventions: Array.from({ length: interventions }, (_, index) => {
      return { id: `${threadId}-${index}`, kind: 'message', at: endedAt }
    })
  }
}

describe('the numbers of the finished tasks', () => {
  it('counts the interventions per task, the cost per merged pull request and the median time to merge', () => {
    const tasks = [
      taskOf({ threadId: 'a', outcome: 'success', spentUsd: 2, hours: 1 }),
      taskOf({
        threadId: 'b',
        outcome: 'flawed',
        spentUsd: 4,
        hours: 3,
        interventions: 2
      }),
      taskOf({
        threadId: 'c',
        outcome: 'blocked',
        spentUsd: 6,
        hours: 9,
        interventions: 1,
        pullRequest: false
      })
    ]

    expect(summarize(tasks)).toStrictEqual({
      tasks: 3,
      interventions: 3,
      interventionsPerTask: 1,
      neededNobody: 1,
      cost: 12,
      costPerTask: 4,
      merged: 2,
      costPerMerge: 6,
      medianMsToMerge: 2 * HOUR_MS
    })
  })

  it('gives no ratio for a period with no task, and no cost per merge when nothing merged', () => {
    const blocked = taskOf({
      threadId: 'a',
      outcome: 'blocked',
      spentUsd: 3,
      hours: 1,
      pullRequest: false
    })

    expect(summarize([])).toMatchObject({
      interventionsPerTask: null,
      costPerTask: null,
      costPerMerge: null,
      medianMsToMerge: null
    })
    expect(summarize([blocked])).toMatchObject({
      costPerTask: 3,
      costPerMerge: null
    })
  })

  it('groups the tasks by the model that ran them, those with no recorded model together', () => {
    const rows = byModel([
      taskOf({
        threadId: 'a',
        outcome: 'success',
        spentUsd: 1,
        hours: 1,
        model: 'model-small'
      }),
      taskOf({ threadId: 'b', outcome: 'success', spentUsd: 3, hours: 1 }),
      taskOf({
        threadId: 'c',
        outcome: 'success',
        spentUsd: 5,
        hours: 1,
        model: 'model-small'
      })
    ])

    expect(
      rows.map(({ model, tasks, costPerTask }) => {
        return { model, tasks, costPerTask }
      })
    ).toStrictEqual([
      { model: 'model-small', tasks: 2, costPerTask: 3 },
      { model: undefined, tasks: 1, costPerTask: 3 }
    ])
  })

  it('counts the outcomes of each calendar week of the period, an empty week included', () => {
    const rows = outcomesPerWeek(
      [
        taskOf({ threadId: 'a', outcome: 'success', spentUsd: 1, hours: 1 }),
        taskOf({
          threadId: 'b',
          outcome: 'blocked',
          spentUsd: 1,
          hours: 1,
          endedAt: MONDAY_NOON + 2 * WEEK_MS
        })
      ],
      { since: MONDAY_NOON - DAY_MS, until: MONDAY_NOON + 2 * WEEK_MS }
    )

    expect(
      rows.filter(({ count }) => {
        return count > 0
      })
    ).toStrictEqual([
      { week: MONDAY.getTime(), outcome: 'success', count: 1 },
      {
        week: new Date('2026-12-07T00:00:00').getTime(),
        outcome: 'blocked',
        count: 1
      }
    ])
    expect(
      new Set(
        rows.map(({ week }) => {
          return week
        })
      )
    ).toStrictEqual(
      new Set([
        MONDAY.getTime(),
        new Date('2026-11-30T00:00:00').getTime(),
        new Date('2026-12-07T00:00:00').getTime()
      ])
    )
  })

  it('writes a long time to merge in days and a short one in minutes', () => {
    expect(formatDuration(NINETEEN_DAYS_TWO_HOURS)).toBe('19 days, 2 hr')
    expect(formatDuration(FORTY_TWO_MINUTES)).toBe('42 min')
  })

  it('writes the time of a setup step to the second', () => {
    expect(formatStepDuration(UNDER_A_SECOND)).toBe('0s')
    expect(formatStepDuration(FORTY_SECONDS)).toBe('40s')
    expect(formatStepDuration(THREE_MINUTES_TWELVE)).toBe('3m 12s')
  })
})
