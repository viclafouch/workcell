import { scaleOrdinal } from '@tanstack/charts/scales/ordinal'
import {
  OUTCOME_STATUSES,
  OUTCOMES,
  type Outcome
} from '#/constants/worker-status.ts'

export const outcomePaint = (outcome: Outcome) => {
  return `var(--status-${OUTCOME_STATUSES[outcome].tone})`
}

export const outcomeColorScale = () => {
  return scaleOrdinal<string, string>()
    .domain(OUTCOMES)
    .range(OUTCOMES.map(outcomePaint))
}
