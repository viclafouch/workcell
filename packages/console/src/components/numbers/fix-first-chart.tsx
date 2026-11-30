import { scaleSymlog } from 'd3-scale'
import {
  defineChart,
  dot,
  ruleX,
  ruleY,
  type ChartPoint,
  type ChartTooltipContent
} from '@tanstack/charts'
import { Chart } from '@tanstack/charts/react'
import { tooltip } from '@tanstack/charts/tooltip'
import { portal } from '@tanstack/charts/tooltip/portal'
import { useNavigate } from '@tanstack/react-router'
import type { WorkerView } from '@workcell/core'
import { OUTCOME_STATUSES } from '#/constants/worker-status.ts'
import { formatDate } from '#/lib/dates.ts'
import { formatUsd } from '#/lib/money.ts'
import {
  endOf,
  formatDuration,
  isMerged,
  median,
  modelName,
  msToEnd
} from '#/lib/numbers.ts'
import { outcomeColorScale, outcomePaint } from './outcomes.ts'

const CHART_HEIGHT = 340

const DOT_RADIUS = 6

const NEEDED_PEOPLE_LINE = 0.5

const ROW_HALF_HEIGHT = 0.5

const JITTER_SPAN = 0.3

const NICE_MULTIPLIERS = { one: 1, two: 2, five: 5 } as const

const DECADE = 10

const niceTicks = (top: number) => {
  const decades = Math.ceil(Math.log10(top)) + 1
  const ticks = Array.from({ length: decades }, (_, exponent) => {
    return Object.values(NICE_MULTIPLIERS).map((multiplier) => {
      return multiplier * DECADE ** exponent
    })
  }).flat()

  return [
    0,
    ...ticks.filter((tick) => {
      return tick <= top
    })
  ]
}

const GOLDEN_RATIO = 0.618_034

const offsetsOf = (tasks: readonly WorkerView[]) => {
  return new Map(
    tasks.map((task, index) => {
      return [
        task.threadId,
        (((index * GOLDEN_RATIO) % 1) - ROW_HALF_HEIGHT) * JITTER_SPAN
      ]
    })
  )
}

const taskTooltipContent = (
  points: readonly ChartPoint<WorkerView>[]
): ChartTooltipContent => {
  const task = points[0]?.datum

  if (task?.outcome === undefined) {
    return { rows: [] }
  }

  return {
    title: task.topic,
    color: outcomePaint(task.outcome.value),
    rows: [
      { label: 'Worker', value: `${task.name}, ${formatDate(endOf(task))}` },
      { label: 'Outcome', value: OUTCOME_STATUSES[task.outcome.value].label },
      {
        label: 'Interventions',
        value: String(task.interventions.length),
        active: true
      },
      { label: 'Cost', value: formatUsd(task.spentUsd) },
      {
        label: isMerged(task) ? 'Start to merge' : 'Start to end',
        value: formatDuration(msToEnd(task))
      },
      {
        label: 'Model',
        value: task.model === undefined ? 'Not recorded' : modelName(task.model)
      }
    ]
  }
}

type FixFirstChartProps = {
  tasks: readonly WorkerView[]
}

export const FixFirstChart = ({ tasks }: FixFirstChartProps) => {
  const navigate = useNavigate()
  const costs = tasks.map(({ spentUsd }) => {
    return spentUsd
  })
  const topCost = Math.max(1, ...costs)
  const topInterventions = Math.max(
    1,
    ...tasks.map(({ interventions }) => {
      return interventions.length
    })
  )
  const offsets = offsetsOf(tasks)
  const definition = defineChart({
    marks: [
      ruleX([median(costs) ?? 0], {
        strokeOpacity: 0.4,
        strokeDasharray: '4 4'
      }),
      ruleY([NEEDED_PEOPLE_LINE], {
        strokeOpacity: 0.4,
        strokeDasharray: '4 4'
      }),
      dot(tasks, {
        x: 'spentUsd',
        y: (task) => {
          return task.interventions.length + (offsets.get(task.threadId) ?? 0)
        },
        color: (task) => {
          return task.outcome?.value
        },
        key: 'threadId',
        r: DOT_RADIUS,
        fillOpacity: 0.85,
        stroke: 'var(--card)',
        strokeWidth: 1.5
      })
    ],
    scales: {
      x: {
        scale: scaleSymlog().domain([0, topCost]).nice(),
        grid: true,
        axis: {
          label: 'Cost of the task',
          ticks: {
            values: niceTicks(topCost),
            format: (value: number) => {
              return `$${value}`
            }
          }
        }
      },
      y: {
        scale: scaleSymlog().domain([
          -ROW_HALF_HEIGHT,
          topInterventions + ROW_HALF_HEIGHT
        ]),
        grid: true,
        axis: {
          label: 'Interventions',
          ticks: { values: niceTicks(topInterventions) }
        }
      }
    },
    color: { scale: outcomeColorScale() },
    tooltip: { use: tooltip, portal, content: taskTooltipContent }
  })

  return (
    <Chart
      definition={definition}
      height={CHART_HEIGHT}
      ariaLabel="Cost and interventions of each finished task"
      onSelect={(point) => {
        if (point !== null) {
          void navigate({
            to: '/workers/$threadId',
            params: { threadId: point.datum.threadId }
          })
        }
      }}
    />
  )
}
