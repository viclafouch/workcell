import {
  ChevronDownIcon,
  CircleCheckIcon,
  CircleXIcon,
  DownloadIcon,
  HardDriveIcon,
  LayersIcon,
  LinkIcon,
  PackageIcon,
  RotateCcwIcon,
  type LucideIcon
} from 'lucide-react'
import { Elapsed } from '#/components/time/elapsed.tsx'
import {
  Trace,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle
} from '#/components/ui/trace.tsx'
import { formatDateTime } from '#/lib/dates.ts'
import type { SetupRuns, SetupStepLine } from '#/lib/sandbox-setup.ts'

const SETUP_STEPS = {
  prebuild: {
    icon: LayersIcon,
    done: 'Waited for the prebuild of its repository',
    running: 'Waiting for the prebuild of its repository'
  },
  create: {
    icon: HardDriveIcon,
    done: 'Created its sandbox',
    running: 'Creating its sandbox'
  },
  clone: {
    icon: DownloadIcon,
    done: 'Cloned the repository',
    running: 'Cloning the repository'
  },
  setup: {
    icon: PackageIcon,
    done: 'Installed its tools',
    running: 'Installing its tools'
  },
  restore: {
    icon: RotateCcwIcon,
    done: 'Restored its changes',
    running: 'Restoring its changes'
  },
  bind: {
    icon: LinkIcon,
    done: 'Bound the workspace',
    running: 'Binding the workspace'
  }
} as const satisfies Record<
  SetupStepLine['step'],
  { icon: LucideIcon; done: string; running: string }
>

const TRACE_STATUS = {
  done: undefined,
  failed: 'error',
  running: 'running'
} as const satisfies Record<
  SetupStepLine['status'],
  'running' | 'error' | undefined
>

const ENDED_ICON_MOTION =
  'transition-[opacity,scale] duration-(--duration-base) ease-out-strong starting:scale-75 starting:opacity-0 motion-reduce:transition-none'

type StepIconProps = {
  line: SetupStepLine
  icon: LucideIcon
}

const StepIcon = ({ line, icon: Icon }: StepIconProps) => {
  if (line.status === 'running') {
    return <Icon />
  }

  return line.status === 'done' ? (
    <CircleCheckIcon className={ENDED_ICON_MOTION} />
  ) : (
    <CircleXIcon className={ENDED_ICON_MOTION} />
  )
}

type StepTitleProps = {
  line: SetupStepLine
}

const StepTitle = ({ line }: StepTitleProps) => {
  const command = line.commands?.join(' && ') ?? ''
  const step = SETUP_STEPS[line.step]
  const stepWords = line.status === 'running' ? step.running : step.done

  return line.label === undefined && command !== '' ? (
    <TraceTitle className="font-mono text-xs">{command}</TraceTitle>
  ) : (
    <TraceTitle>{line.label ?? stepWords}</TraceTitle>
  )
}

type StepListProps = {
  steps: readonly SetupStepLine[]
}

const StepList = ({ steps }: StepListProps) => {
  return (
    <Trace>
      {steps.map((line, index) => {
        return (
          // oxlint-disable-next-line react/no-array-index-key -- a setup step can repeat, so its position is its identity
          <TraceLine key={index} status={TRACE_STATUS[line.status]}>
            <TraceIcon>
              <StepIcon line={line} icon={SETUP_STEPS[line.step].icon} />
            </TraceIcon>
            <StepTitle line={line} />
            <TraceDescription>
              <Elapsed
                since={line.startedAt}
                until={line.endedAt}
                unit="second"
              />
            </TraceDescription>
          </TraceLine>
        )
      })}
    </Trace>
  )
}

type EarlierRunProps = {
  steps: readonly SetupStepLine[]
}

const EarlierRun = ({ steps }: EarlierRunProps) => {
  const [first] = steps
  const last = steps.at(-1)

  return first === undefined ? null : (
    <details className="disclosure">
      <summary>
        <ChevronDownIcon aria-hidden />
        <span>
          Earlier setup, at{' '}
          <time dateTime={new Date(first.startedAt).toISOString()}>
            {formatDateTime(first.startedAt)}
          </time>
          , took{' '}
          <Elapsed
            since={first.startedAt}
            until={last?.endedAt}
            unit="second"
          />
        </span>
      </summary>
      <div className="pt-2">
        <StepList steps={steps} />
      </div>
    </details>
  )
}

type SetupStepsProps = {
  runs: SetupRuns
}

export const SetupSteps = ({
  runs: { steps, earlierRuns }
}: SetupStepsProps) => {
  if (steps.length === 0 && earlierRuns.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Setup steps show here once the worker sets up its sandbox.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <StepList steps={steps} />
      {earlierRuns.map((run) => {
        return <EarlierRun key={run[0]?.startedAt} steps={run} />
      })}
    </div>
  )
}
