import { useNow, type NowUnit } from '#/hooks/use-now.ts'
import { formatDuration, formatStepDuration } from '#/lib/numbers.ts'

type ElapsedProps = {
  since: number
  until?: number
  unit?: NowUnit
}

const FORMAT_OF_UNIT = {
  minute: formatDuration,
  second: formatStepDuration
} as const satisfies Record<NowUnit, (ms: number) => string>

export const Elapsed = ({ since, until, unit = 'minute' }: ElapsedProps) => {
  const now = useNow(unit)

  return (
    <span className="tabular-nums whitespace-nowrap">
      {FORMAT_OF_UNIT[unit]((until ?? now) - since)}
    </span>
  )
}
