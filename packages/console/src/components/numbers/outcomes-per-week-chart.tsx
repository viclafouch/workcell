import { barY, defineChart } from '@tanstack/charts'
import { Chart } from '@tanstack/charts/react'
import { scaleBand } from '@tanstack/charts/scales/band'
import { scaleLinear } from '@tanstack/charts/scales/linear'
import { tooltip } from '@tanstack/charts/tooltip'
import type { WorkerView } from '@workcell/core'
import { outcomesPerWeek } from '#/lib/numbers.ts'
import { outcomeColorScale } from './outcomes.ts'

const CHART_HEIGHT = 300

const WIDEST_BAR = 48

const BAR_PADDING = 0.25

const weekFormat = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric'
})

type OutcomesPerWeekChartProps = {
  tasks: readonly WorkerView[]
  since: number
  until: number
}

export const OutcomesPerWeekChart = ({
  tasks,
  since,
  until
}: OutcomesPerWeekChartProps) => {
  const rows = outcomesPerWeek(tasks, { since, until }).map((row) => {
    return { ...row, week: weekFormat.format(row.week) }
  })
  const definition = defineChart({
    marks: [
      barY(rows, {
        x: 'week',
        y: 'count',
        color: 'outcome',
        radius: 2,
        inset: 1,
        maxThickness: WIDEST_BAR
      })
    ],
    scales: {
      x: {
        scale: () => {
          return scaleBand().padding(BAR_PADDING)
        }
      },
      y: {
        scale: scaleLinear,
        nice: true,
        grid: true,
        axis: { ticks: { count: 4 } }
      }
    },
    color: { scale: outcomeColorScale() },
    focus: 'group-x',
    tooltip
  })

  return (
    <Chart
      definition={definition}
      height={CHART_HEIGHT}
      ariaLabel="Outcomes of the finished tasks, week by week"
    />
  )
}
