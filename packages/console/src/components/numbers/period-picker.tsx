import { ToggleGroup, ToggleGroupItem } from '#/components/ui/toggle-group.tsx'
import { PERIODS, matchIsPeriod, type Period } from '#/lib/numbers.ts'

const PERIOD_LABELS = {
  '7d': '7 days',
  '30d': '30 days',
  '90d': '90 days',
  all: 'All'
} as const satisfies Record<Period, string>

type PeriodPickerProps = {
  period: Period
  onChange: (period: Period) => void
}

export const PeriodPicker = ({ period, onChange }: PeriodPickerProps) => {
  return (
    <ToggleGroup
      aria-label="Period"
      variant="outline"
      spacing={0}
      value={[period]}
      onValueChange={(values) => {
        const [next] = values

        if (matchIsPeriod(next)) {
          onChange(next)
        }
      }}
    >
      {PERIODS.map((value) => {
        return (
          <ToggleGroupItem key={value} value={value} size="sm">
            {PERIOD_LABELS[value]}
          </ToggleGroupItem>
        )
      })}
    </ToggleGroup>
  )
}
