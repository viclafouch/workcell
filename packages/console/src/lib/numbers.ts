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

const MINUTE_MS = 60_000

const HOUR_MS = 3_600_000

const DAY_MS = 86_400_000

const WEEK_DAYS = 7

const MONDAY = 1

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

const startOfWeek = (time: number) => {
  const day = new Date(time)
  day.setHours(0, 0, 0, 0)
  day.setDate(day.getDate() - ((day.getDay() - MONDAY + WEEK_DAYS) % WEEK_DAYS))

  return day.getTime()
}

const weeksBetween = (first: number, last: number) => {
  const weeks: number[] = []

  for (
    let week = startOfWeek(first);
    week <= last;
    week = startOfWeek(week + WEEK_DAYS * DAY_MS + HOUR_MS)
  ) {
    weeks.push(week)
  }

  return weeks
}

export const outcomesPerWeek = (
  tasks: readonly WorkerView[],
  { since, until }: { since: number; until: number }
) => {
  const ends = tasks.map(endOf)
  const first = Math.max(since, Math.min(until, ...ends))

  return weeksBetween(first, until).flatMap((week) => {
    const outcomes = tasks.flatMap((task) => {
      return startOfWeek(endOf(task)) === week && task.outcome !== undefined
        ? [task.outcome.value]
        : []
    })

    return OUTCOMES.map((outcome: Outcome) => {
      return {
        week,
        outcome,
        count: outcomes.filter((value) => {
          return value === outcome
        }).length
      }
    })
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

export const modelName = (model: string) => {
  return model.split('/').at(-1) ?? model
}
