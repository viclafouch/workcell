import { useNow } from '#/hooks/use-now.ts'
import { formatDuration } from '#/lib/numbers.ts'

type ElapsedProps = {
  since: number
  until?: number
}

export const Elapsed = ({ since, until }: ElapsedProps) => {
  const now = useNow()

  return (
    <span className="tabular whitespace-nowrap">
      {formatDuration((until ?? now) - since)}
    </span>
  )
}
