import { ChartLineIcon } from 'lucide-react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { FixFirstChart } from '#/components/numbers/fix-first-chart.tsx'
import { ModelTable } from '#/components/numbers/model-table.tsx'
import { OutcomeLegend } from '#/components/numbers/outcome-legend.tsx'
import { OutcomesPerWeekChart } from '#/components/numbers/outcomes-per-week-chart.tsx'
import { PeriodPicker } from '#/components/numbers/period-picker.tsx'
import { ScoreTiles } from '#/components/numbers/score-tiles.tsx'
import { Card } from '#/components/ui/card.tsx'
import { matchIsPeriod, summarize, type Period } from '#/lib/numbers.ts'
import { listFinishedTasksQueryOpts } from '#/queries/numbers.ts'
import { EmptySection } from './-components/empty-section.tsx'

const DEFAULT_PERIOD: Period = '30d'

const NumbersPage = () => {
  const { period } = Route.useSearch()
  const navigate = Route.useNavigate()
  const finishedQuery = useSuspenseQuery(listFinishedTasksQueryOpts(period))

  return (
    <div className="page">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl leading-tight font-semibold">Numbers</h1>
        <PeriodPicker
          period={period}
          onChange={(next) => {
            void navigate({ search: { period: next }, replace: true })
          }}
        />
      </div>
      {finishedQuery.data.tasks.length === 0 ? (
        <EmptySection
          icon={ChartLineIcon}
          title="No task finished in this period"
          description="Each task a worker ends shows here with its cost, its outcome and every time a person stepped in. Pick a longer period to see older ones."
        />
      ) : (
        <>
          <ScoreTiles summary={summarize(finishedQuery.data.tasks)} />
          <Card className="gap-3 px-4 @6xl/main:col-span-8">
            <div className="flex flex-col gap-1">
              <h2 className="text-lg font-semibold">Where to fix first</h2>
              <p className="text-sm text-muted-foreground">
                Each dot is a task: open it with a click. Top right, it cost
                more than most and needed people.
              </p>
            </div>
            <FixFirstChart tasks={finishedQuery.data.tasks} />
            <OutcomeLegend />
          </Card>
          <Card className="gap-3 px-4 @6xl/main:col-span-4">
            <h2 className="text-lg font-semibold">Outcomes per week</h2>
            <OutcomesPerWeekChart
              tasks={finishedQuery.data.tasks}
              since={finishedQuery.data.since}
              until={finishedQuery.data.until}
            />
            <OutcomeLegend />
          </Card>
          <Card className="gap-3 px-4">
            <h2 className="text-lg font-semibold">By model</h2>
            <ModelTable tasks={finishedQuery.data.tasks} />
          </Card>
        </>
      )}
    </div>
  )
}

export const Route = createFileRoute('/_app/numbers')({
  staticData: { section: 'Overview', crumb: 'Numbers' },
  validateSearch: (search: Record<string, unknown>) => {
    return {
      period: matchIsPeriod(search.period) ? search.period : DEFAULT_PERIOD
    }
  },
  loaderDeps: ({ search }) => {
    return { period: search.period }
  },
  loader: async ({ context, deps }) => {
    await context.queryClient.query(listFinishedTasksQueryOpts(deps.period))
  },
  head: () => {
    return { meta: [{ title: 'Numbers' }] }
  },
  component: NumbersPage
})
