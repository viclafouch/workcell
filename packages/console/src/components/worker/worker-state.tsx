import type { WorkerView } from '@workcell/core'
import { Hint } from '#/components/status/hint.tsx'
import { statusOfWorker } from '#/constants/worker-status.ts'
import { StatusDot } from './status-dot.tsx'

type WorkerStateProps = {
  worker: WorkerView
}

export const WorkerState = ({ worker }: WorkerStateProps) => {
  const status = statusOfWorker(worker)

  return (
    <Hint label={status.hint}>
      <span
        data-status={status.tone}
        className="inline-flex items-center gap-2 text-sm whitespace-nowrap"
      >
        <StatusDot tone={status.tone} />
        <span className="text-status">{status.label}</span>
      </span>
    </Hint>
  )
}
