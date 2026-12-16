import { timeMonday } from 'd3-time'
import { binTimeX } from '@tanstack/charts/transform/bin-time'
import type { WorkerView } from '@workcell/core'
import { OUTCOMES, type Outcome } from '#/constants/worker-status.ts'

export const PERIODS = ['7d', '30d', '90d', 'all'] as const

export type Period = (typeof PERIODS)[number]

export const PERIOD_DAYS = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  all: null
} as const satisfies Record<Period, number | null>

const SECOND_MS = 1000

const SECONDS_PER_MINUTE = 60

const MINUTE_MS = 60_000

const HOUR_MS = 3_600_000

const DAY_MS = 86_400_000

export const matchIsPeriod = (value: unknown): value is Period => {
  return PERIODS.some((period) => {
    return period === value
  })
}

export const endOf = (task: WorkerView) => {
  return task.outcome?.changedAt ?? task.lastActiveAt ?? task.startedAt
}

export const isMerged = (task: WorkerView) => {
  return (
    task.pullRequest !== undefined &&
    (task.outcome?.value === 'success' || task.outcome?.value === 'flawed')
  )
}

export const msToEnd = (task: WorkerView) => {
  return Math.max(0, endOf(task) - task.startedAt)
}

const sum = (values: readonly number[]) => {
  return values.reduce((total, value) => {
    return total + value
  }, 0)
}

export const median = (values: readonly number[]) => {
  const sorted = values.toSorted((first, second) => {
    return first - second
  })
  const middle = Math.floor(sorted.length / 2)

  if (sorted.length === 0) {
    return null
  }

  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

export const summarize = (tasks: readonly WorkerView[]) => {
  const interventions = sum(
    tasks.map((task) => {
      return task.interventions.length
    })
  )
  const cost = sum(
    tasks.map((task) => {
      return task.spentUsd
    })
  )
  const merged = tasks.filter(isMerged)

  return {
    tasks: tasks.length,
    interventions,
    interventionsPerTask:
      tasks.length === 0 ? null : interventions / tasks.length,
    neededNobody: tasks.filter((task) => {
      return task.interventions.length === 0
    }).length,
    cost,
    costPerTask: tasks.length === 0 ? null : cost / tasks.length,
    merged: merged.length,
    costPerMerge: merged.length === 0 ? null : cost / merged.length,
    medianMsToMerge: median(merged.map(msToEnd))
  }
}

export type Summary = ReturnType<typeof summarize>

export const byModel = (tasks: readonly WorkerView[]) => {
  const models = [
    ...new Set(
      tasks.map(({ model }) => {
        return model
      })
    )
  ]

  return models.map((model) => {
    return {
      model,
      ...summarize(
        tasks.filter((task) => {
          return task.model === model
        })
      )
    }
  })
}

const outcomeOrder = (outcome: Outcome) => {
  return OUTCOMES.indexOf(outcome)
}

export const outcomesPerWeek = (
  tasks: readonly WorkerView[],
  { since, until }: { since: number; until: number }
) => {
  const first = Math.max(since, Math.min(until, ...tasks.map(endOf)))
  const ended = tasks
    .flatMap((task) => {
      return task.outcome === undefined
        ? []
        : [{ end: new Date(endOf(task)), outcome: task.outcome.value }]
    })
    .toSorted((left, right) => {
      return outcomeOrder(left.outcome) - outcomeOrder(right.outcome)
    })

  return binTimeX(ended, {
    value: 'end',
    interval: timeMonday,
    by: 'outcome',
    domain: [new Date(first), new Date(until)]
  }).map(({ x1, outcome, value }) => {
    return { week: x1.getTime(), outcome, count: value }
  })
}

const ratio = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })

export const formatRatio = (value: number) => {
  return ratio.format(value)
}

const durationFormat = new Intl.DurationFormat('en', { style: 'short' })

export const formatDuration = (ms: number) => {
  const days = Math.floor(ms / DAY_MS)
  const hours = Math.floor((ms % DAY_MS) / HOUR_MS)
  const minutes = Math.round((ms % HOUR_MS) / MINUTE_MS)

  if (days > 0) {
    return durationFormat.format({ days, hours })
  }

  return hours > 0
    ? durationFormat.format({ hours, minutes })
    : durationFormat.format({ minutes: Math.max(1, minutes) })
}

const stepDurationFormat = new Intl.DurationFormat('en', { style: 'narrow' })

export const formatStepDuration = (ms: number) => {
  const totalSeconds = Math.max(0, Math.floor(ms / SECOND_MS))
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE)
  const seconds = totalSeconds % SECONDS_PER_MINUTE

  return minutes === 0
    ? stepDurationFormat.format({ seconds })
    : stepDurationFormat.format({ minutes, seconds })
}

export const modelName = (model: string) => {
  return model.split('/').at(-1) ?? model
}
