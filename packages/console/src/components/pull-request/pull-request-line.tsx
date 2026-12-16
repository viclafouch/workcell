import type React from 'react'
import { useQuery } from '@tanstack/react-query'
import type { WorkerView } from '@workcell/core'
import { StatusDot } from '#/components/worker/status-dot.tsx'
import {
  checksSummaryOf,
  PULL_REQUEST_STATES,
  pullRequestStateKeyOf,
  type Signal
} from '#/constants/pull-request-status.ts'
import type { StatusTone } from '#/constants/worker-status.ts'
import { getPullRequestQueryOpts } from '#/queries/pull-requests.ts'
import type { PullRequestRead } from '#/server/pull-requests.functions.ts'
import { MergeQueuePlace } from './merge-queue-place.tsx'

const TONES_OF_SIGNALS = {
  success: 'success',
  danger: 'failed',
  attention: 'waiting',
  done: 'success',
  neutral: 'idle'
} as const satisfies Record<Signal, StatusTone>

const SETTLED_STATES = new Set(['merged', 'closed'])

const pullRequestOfRead = (read: PullRequestRead | null) => {
  return read !== null && 'pullRequest' in read ? read.pullRequest : null
}

type QueuedPlaceProps = {
  isQueued: boolean
  entry: React.ComponentProps<typeof MergeQueuePlace>['entry'] | undefined
}

const QueuedPlace = ({ isQueued, entry }: QueuedPlaceProps) => {
  return !isQueued || entry === undefined ? null : (
    <span className="text-label text-muted-foreground">
      <MergeQueuePlace entry={entry} />
    </span>
  )
}

type PullRequestLineProps = {
  worker: Pick<WorkerView, 'pullRequest' | 'pullRequestRevision'>
}

export const PullRequestLine = ({ worker }: PullRequestLineProps) => {
  const pullRequestQuery = useQuery({
    ...getPullRequestQueryOpts(worker.pullRequest, worker.pullRequestRevision),
    select: pullRequestOfRead
  })

  if (worker.pullRequest === undefined) {
    return (
      <span className="text-sm text-muted-foreground">No pull request yet</span>
    )
  }

  if (pullRequestQuery.data === undefined || pullRequestQuery.data === null) {
    return <span className="text-sm text-muted-foreground">Pull request</span>
  }

  const stateKey = pullRequestStateKeyOf(pullRequestQuery.data)
  const { label, icon: Icon } = PULL_REQUEST_STATES[stateKey]
  const checks = checksSummaryOf(pullRequestQuery.data.checkCounts)
  const checksTone = TONES_OF_SIGNALS[checks.signal]

  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
      <span data-state={stateKey} data-size="sm" className="state-label">
        <Icon aria-hidden />
        {label}
      </span>
      <span className="font-mono text-label text-muted-foreground">
        {pullRequestQuery.data.key}
      </span>
      <QueuedPlace
        isQueued={stateKey === 'queued'}
        entry={pullRequestQuery.data.mergeQueueEntry}
      />
      {SETTLED_STATES.has(stateKey) ? null : (
        <span
          data-status={checksTone}
          className="inline-flex items-center gap-1.5 text-label text-status"
        >
          <StatusDot tone={checksTone} />
          {checks.label}
        </span>
      )}
    </span>
  )
}
