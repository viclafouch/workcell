import { cn } from 'cn'
import { Card } from '#/components/ui/card.tsx'
import { countOf } from '#/lib/count-words.ts'
import { formatUsd } from '#/lib/money.ts'
import { formatDuration, formatRatio, type Summary } from '#/lib/numbers.ts'

const NONE_MERGED = 'None merged'

type ScoreTileProps = {
  label: string
  value: string
  detail: string
  className: string
}

const ScoreTile = ({ label, value, detail, className }: ScoreTileProps) => {
  return (
    <Card size="sm" className={cn('gap-1 px-4', className)}>
      <span className="text-label text-muted-foreground">{label}</span>
      <span className="text-2xl font-semibold tabular-nums">{value}</span>
      <span className="text-label text-muted-foreground">{detail}</span>
    </Card>
  )
}

type ScoreTilesProps = {
  summary: Summary
}

export const ScoreTiles = ({ summary }: ScoreTilesProps) => {
  return (
    <>
      <Card
        size="sm"
        data-status={summary.interventions === 0 ? 'success' : 'waiting'}
        className="gap-1 px-4 @6xl/main:col-span-6"
      >
        <span className="text-label text-muted-foreground">
          Interventions per task, the number to drive to zero
        </span>
        <span className="text-5xl font-semibold text-status tabular-nums">
          {formatRatio(summary.interventionsPerTask ?? 0)}
        </span>
        <span className="text-label text-muted-foreground">
          {summary.neededNobody} of {countOf(summary.tasks, 'task', 'tasks')}{' '}
          needed nobody
        </span>
      </Card>
      <ScoreTile
        className="col-span-6 @2xl/main:col-span-4 @6xl/main:col-span-2"
        label="Cost per task"
        value={formatUsd(summary.costPerTask ?? 0)}
        detail={`${formatUsd(summary.cost)} in total`}
      />
      <ScoreTile
        className="col-span-6 @2xl/main:col-span-4 @6xl/main:col-span-2"
        label="Cost per merged pull request"
        value={
          summary.costPerMerge === null
            ? NONE_MERGED
            : formatUsd(summary.costPerMerge)
        }
        detail={`${summary.merged} merged`}
      />
      <ScoreTile
        className="col-span-12 @2xl/main:col-span-4 @6xl/main:col-span-2"
        label="Start to merge"
        value={
          summary.medianMsToMerge === null
            ? NONE_MERGED
            : formatDuration(summary.medianMsToMerge)
        }
        detail="median of merged tasks"
      />
    </>
  )
}
