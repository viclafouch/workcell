import { OUTCOME_STATUSES, OUTCOMES } from '#/constants/worker-status.ts'

export const OutcomeLegend = () => {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-label text-muted-foreground">
      {OUTCOMES.map((outcome) => {
        const { tone, label } = OUTCOME_STATUSES[outcome]

        return (
          <li key={outcome} className="flex items-center gap-1.5">
            <span
              aria-hidden
              data-status={tone}
              className="size-2.5 shrink-0 rounded-full bg-(--status)"
            />
            {label}
          </li>
        )
      })}
    </ul>
  )
}
