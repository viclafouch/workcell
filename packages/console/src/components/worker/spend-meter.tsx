import { Hint } from '#/components/status/hint.tsx'
import { Progress, ProgressLabel } from '#/components/ui/progress.tsx'
import type { StatusTone } from '#/constants/worker-status.ts'
import { formatUsd } from '#/lib/money.ts'

const WARNING_SHARE = 0.7

const ALERT_SHARE = 0.9

const toneOfSpend = (share: number): StatusTone => {
  if (share >= ALERT_SHARE) {
    return 'failed'
  }

  return share >= WARNING_SHARE ? 'waiting' : 'running'
}

type SpendMeterProps = {
  spentUsd: number
  budgetUsd?: number
}

export const SpendMeter = ({ spentUsd, budgetUsd }: SpendMeterProps) => {
  if (budgetUsd === undefined) {
    return (
      <Hint label="What its model calls cost.">
        <span className="tabular-nums text-sm whitespace-nowrap">
          {formatUsd(spentUsd)}
          <span className="text-muted-foreground"> spent</span>
        </span>
      </Hint>
    )
  }

  return (
    <Hint
      label={`${formatUsd(spentUsd)} spent of a ${formatUsd(budgetUsd)} budget. The worker asks a person before it spends more.`}
    >
      <Progress
        value={Math.min(spentUsd, budgetUsd)}
        max={budgetUsd}
        data-status={toneOfSpend(spentUsd / budgetUsd)}
        aria-label="Spend against the budget"
        getAriaValueText={() => {
          return `${formatUsd(spentUsd)} of ${formatUsd(budgetUsd)}`
        }}
        className="cell-meter"
      >
        <ProgressLabel className="tabular-nums text-sm font-normal whitespace-nowrap">
          {formatUsd(spentUsd)}
          <span className="text-muted-foreground">
            {' '}
            of {formatUsd(budgetUsd)}
          </span>
        </ProgressLabel>
      </Progress>
    </Hint>
  )
}

type SpendLabelProps = SpendMeterProps

export const SpendLabel = ({ spentUsd, budgetUsd }: SpendLabelProps) => {
  const tone =
    budgetUsd === undefined ? 'idle' : toneOfSpend(spentUsd / budgetUsd)

  return (
    <span
      data-status={tone === 'running' ? 'idle' : tone}
      className="tabular-nums text-sm whitespace-nowrap"
    >
      <span
        className={
          tone === 'running' || tone === 'idle' ? undefined : 'text-status'
        }
      >
        {formatUsd(spentUsd)}
      </span>
      {budgetUsd === undefined ? null : (
        <span className="text-muted-foreground">
          {' '}
          of {formatUsd(budgetUsd)}
        </span>
      )}
    </span>
  )
}
