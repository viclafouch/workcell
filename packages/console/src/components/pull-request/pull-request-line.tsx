import type { PullRequestDetails, WorkerView } from '@workcell/core'
import { StatusDot } from '#/components/worker/status-dot.tsx'
import {
  PULL_REQUEST_STATES,
  pullRequestVerdictOf,
  type PullRequestVerdict,
  type Signal
} from '#/constants/pull-request-status.ts'
import type { StatusTone } from '#/constants/worker-status.ts'
import { nowLineOf } from '#/lib/worker-now.ts'

const TONES_OF_SIGNALS = {
  success: 'success',
  danger: 'failed',
  attention: 'running',
  done: 'success',
  neutral: 'idle'
} as const satisfies Record<Signal, StatusTone>

const verdictOfPullRequest = (pullRequest: PullRequestDetails | null) => {
  return pullRequest === null
    ? null
    : { key: pullRequest.key, verdict: pullRequestVerdictOf(pullRequest) }
}

type VerdictProps = {
  pullRequestKey: string
  verdict: PullRequestVerdict
}

const Verdict = ({ pullRequestKey, verdict }: VerdictProps) => {
  const tone = TONES_OF_SIGNALS[verdict.signal]
  const { label, icon: Icon } = PULL_REQUEST_STATES[verdict.stateKey]

  return (
    <span className="verdict">
      <span
        data-state={verdict.stateKey}
        data-size="sm"
        className="state-label"
      >
        <Icon aria-hidden />
        {label}
      </span>
      {verdict.detail === undefined ? null : (
        <span
          data-status={tone}
          className="inline-flex min-w-0 items-center gap-1.5"
        >
          <StatusDot tone={tone} />
          <span className="truncate text-status">{verdict.detail}</span>
        </span>
      )}
      <span className="ml-auto font-mono text-label text-muted-foreground">
        {pullRequestKey}
      </span>
    </span>
  )
}

type VerdictRead = ReturnType<typeof verdictOfPullRequest> | undefined

type VerdictOrWaitProps = {
  read: VerdictRead | 'none'
}

const PLACEHOLDERS = {
  none: 'No pull request yet',
  reading: 'Reads its pull request'
} as const

const VerdictOrWait = ({ read }: VerdictOrWaitProps) => {
  if (read === 'none' || read === undefined || read === null) {
    return (
      <span data-status="idle" className="verdict text-muted-foreground">
        {PLACEHOLDERS[read === 'none' ? 'none' : 'reading']}
      </span>
    )
  }

  return <Verdict pullRequestKey={read.key} verdict={read.verdict} />
}

const readOf = (
  { pullRequest: url }: Pick<WorkerView, 'pullRequest'>,
  pullRequest: PullRequestDetails | null | undefined
): VerdictRead | 'none' => {
  if (url === undefined) {
    return 'none'
  }

  return pullRequest === undefined
    ? undefined
    : verdictOfPullRequest(pullRequest)
}

type PullRequestLineProps = {
  worker: WorkerView
  pullRequest: PullRequestDetails | null | undefined
}

export const PullRequestLine = ({
  worker,
  pullRequest
}: PullRequestLineProps) => {
  const read = readOf(worker, pullRequest)
  const verdict = typeof read === 'object' ? (read?.verdict ?? null) : null

  return (
    <span className="flex flex-col gap-1.5">
      <VerdictOrWait read={read} />
      <span
        dir="auto"
        className="line-clamp-2 text-sm text-pretty text-muted-foreground"
      >
        {nowLineOf(worker, verdict)}
      </span>
    </span>
  )
}
