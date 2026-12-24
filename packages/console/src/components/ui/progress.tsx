import { cn } from 'cn'
import { Progress as ProgressPrimitive } from '@base-ui/react/progress'

type ProgressProps = ProgressPrimitive.Root.Props

const Progress = ({ className, children, value, ...props }: ProgressProps) => {
  return (
    <ProgressPrimitive.Root
      value={value}
      data-slot="progress"
      className={cn('flex flex-wrap gap-3', className)}
      {...props}
    >
      {children}
      <ProgressTrack>
        <ProgressIndicator />
      </ProgressTrack>
    </ProgressPrimitive.Root>
  )
}

type ProgressTrackProps = ProgressPrimitive.Track.Props

const ProgressTrack = ({ className, ...props }: ProgressTrackProps) => {
  return (
    <ProgressPrimitive.Track
      className={cn(
        'relative flex h-1.5 w-full items-center overflow-x-hidden rounded-full bg-muted',
        className
      )}
      data-slot="progress-track"
      {...props}
    />
  )
}

type ProgressIndicatorProps = ProgressPrimitive.Indicator.Props

const ProgressIndicator = ({ className, ...props }: ProgressIndicatorProps) => {
  return (
    <ProgressPrimitive.Indicator
      data-slot="progress-indicator"
      className={cn('h-full bg-primary transition-all', className)}
      {...props}
    />
  )
}

type ProgressLabelProps = ProgressPrimitive.Label.Props

const ProgressLabel = ({ className, ...props }: ProgressLabelProps) => {
  return (
    <ProgressPrimitive.Label
      className={cn('text-sm font-medium', className)}
      data-slot="progress-label"
      {...props}
    />
  )
}

type ProgressValueProps = ProgressPrimitive.Value.Props

const ProgressValue = ({ className, ...props }: ProgressValueProps) => {
  return (
    <ProgressPrimitive.Value
      className={cn(
        'ml-auto text-sm text-muted-foreground tabular-nums',
        className
      )}
      data-slot="progress-value"
      {...props}
    />
  )
}

export {
  Progress,
  ProgressTrack,
  ProgressIndicator,
  ProgressLabel,
  ProgressValue
}
