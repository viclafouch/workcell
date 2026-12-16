import {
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
import type { SetupStepLine } from '#/lib/sandbox-setup.ts'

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

type SetupStepsProps = {
  steps: readonly SetupStepLine[]
}

export const SetupSteps = ({ steps }: SetupStepsProps) => {
  if (steps.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Setup steps show here once the worker sets up its sandbox.
      </p>
    )
  }

  return (
    <Trace>
      {steps.map((line, index) => {
        const step = SETUP_STEPS[line.step]
        const isRunning = line.status === 'running'

        return (
          // oxlint-disable-next-line react/no-array-index-key -- a setup step can repeat, so its position is its identity
          <div key={index} className="flex min-w-0 flex-col gap-0.5">
            <TraceLine status={TRACE_STATUS[line.status]}>
              <TraceIcon>
                <StepIcon line={line} icon={step.icon} />
              </TraceIcon>
              <TraceTitle>{isRunning ? step.running : step.done}</TraceTitle>
              <TraceDescription>
                <Elapsed
                  since={line.startedAt}
                  until={line.endedAt}
                  unit="second"
                />
              </TraceDescription>
            </TraceLine>
            {line.commands === undefined ? null : (
              <span className="truncate pl-6 font-mono text-xs text-muted-foreground">
                {line.commands.join(' && ')}
              </span>
            )}
          </div>
        )
      })}
    </Trace>
  )
}
