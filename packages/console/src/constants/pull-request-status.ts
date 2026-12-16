import {
  CheckIcon,
  CircleIcon,
  CircleMinusIcon,
  CircleSlashIcon,
  GitMergeIcon,
  GitPullRequestArrowIcon,
  GitPullRequestClosedIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
  XIcon,
  type LucideIcon
} from 'lucide-react'
import type {
  PullRequestCheckCounts,
  PullRequestCheckState,
  PullRequestDetails,
  PullRequestMergeQueueEntryState,
  PullRequestMergeStatus,
  PullRequestReviewState
} from '@workcell/core'
import { formatCount, formatOrdinal } from '#/lib/count-words.ts'

export type Signal = 'success' | 'danger' | 'attention' | 'done' | 'neutral'

type PullRequestStateKey = PullRequestDetails['state'] | 'queued'

type StateLook = {
  label: string
  hint: string
  icon: LucideIcon
}

export const PULL_REQUEST_STATES = {
  open: {
    label: 'Open',
    hint: 'The pull request waits for its checks and its merge.',
    icon: GitPullRequestIcon
  },
  draft: {
    label: 'Draft',
    hint: 'The pull request is a draft: it cannot merge yet.',
    icon: GitPullRequestDraftIcon
  },
  queued: {
    label: 'Queued',
    hint: 'The pull request waits its turn in the merge queue of its base branch.',
    icon: GitPullRequestArrowIcon
  },
  merged: {
    label: 'Merged',
    hint: 'The change landed on its base branch.',
    icon: GitMergeIcon
  },
  closed: {
    label: 'Closed',
    hint: 'The pull request closed without a merge.',
    icon: GitPullRequestClosedIcon
  }
} as const satisfies Record<PullRequestStateKey, StateLook>

export const pullRequestStateKeyOf = ({
  state,
  mergeQueueEntry
}: Pick<
  PullRequestDetails,
  'state' | 'mergeQueueEntry'
>): PullRequestStateKey => {
  return state === 'open' && mergeQueueEntry !== undefined ? 'queued' : state
}

type SignalLook = {
  signal: Signal
  label: string
}

type CheckLook = SignalLook & {
  icon: LucideIcon
}

export const CHECK_STATUSES = {
  pending: { signal: 'attention', label: 'Running', icon: CircleIcon },
  success: { signal: 'success', label: 'Passed', icon: CheckIcon },
  failure: { signal: 'danger', label: 'Failed', icon: XIcon },
  cancelled: { signal: 'neutral', label: 'Cancelled', icon: CircleSlashIcon },
  skipped: { signal: 'neutral', label: 'Skipped', icon: CircleSlashIcon },
  neutral: { signal: 'neutral', label: 'Neutral', icon: CircleMinusIcon }
} as const satisfies Record<PullRequestCheckState, CheckLook>

export const MERGE_STATUSES = {
  ready: { signal: 'success', label: 'Ready to merge' },
  blocked: {
    signal: 'danger',
    label: 'Merge blocked: a required check or review is missing'
  },
  'checks-failing': {
    signal: 'attention',
    label: 'Mergeable, with checks that fail'
  },
  conflicts: { signal: 'danger', label: 'Conflicts with its base branch' },
  behind: { signal: 'attention', label: 'Behind its base branch' },
  unknown: { signal: 'neutral', label: 'Merge status not known yet' }
} as const satisfies Record<PullRequestMergeStatus, SignalLook>

export const MERGE_QUEUE_ENTRY_STATES = {
  queued: { signal: 'neutral', label: 'waits its turn' },
  'awaiting-checks': { signal: 'attention', label: 'its merge checks run' },
  mergeable: { signal: 'success', label: 'ready to merge' },
  unmergeable: { signal: 'danger', label: 'cannot merge' },
  locked: { signal: 'neutral', label: 'locked' }
} as const satisfies Record<PullRequestMergeQueueEntryState, SignalLook>

export const REVIEW_STATES = {
  requested: { signal: 'attention', label: 'Review requested' },
  approved: { signal: 'success', label: 'Approved' },
  'changes-requested': { signal: 'danger', label: 'Changes requested' },
  commented: { signal: 'neutral', label: 'Commented' }
} as const satisfies Record<PullRequestReviewState, SignalLook>

export const CHECK_ORDER = [
  'failure',
  'pending',
  'success',
  'cancelled',
  'neutral',
  'skipped'
] as const satisfies readonly PullRequestCheckState[]

export const checkTotalOf = (counts: PullRequestCheckCounts) => {
  return CHECK_ORDER.reduce((total, state) => {
    return total + counts[state]
  }, 0)
}

export const checkCountLineOf = (counts: PullRequestCheckCounts) => {
  return CHECK_ORDER.flatMap((state) => {
    return counts[state] === 0
      ? []
      : [
          `${formatCount(counts[state])} ${CHECK_STATUSES[state].label.toLowerCase()}`
        ]
  }).join(', ')
}

const checksSignalOf = (counts: PullRequestCheckCounts): Signal => {
  if (counts.failure > 0) {
    return 'danger'
  }

  if (counts.pending > 0) {
    return 'attention'
  }

  return counts.success > 0 ? 'success' : 'neutral'
}

const CHECK_VERDICTS = {
  danger: 'Checks failed',
  attention: 'Checks running',
  success: 'Checks passed',
  done: 'Checks passed',
  neutral: 'No checks reported'
} as const satisfies Record<Signal, string>

export const checksSummaryOf = (counts: PullRequestCheckCounts): SignalLook => {
  const signal = checksSignalOf(counts)

  return { signal, label: CHECK_VERDICTS[signal] }
}

export type PullRequestVerdict = SignalLook & {
  stateKey: PullRequestStateKey
  hasRunningChecks: boolean
}

export const pullRequestVerdictOf = (
  pullRequest: Pick<
    PullRequestDetails,
    'state' | 'mergeQueueEntry' | 'checkCounts'
  >
): PullRequestVerdict => {
  const stateKey = pullRequestStateKeyOf(pullRequest)
  const { mergeQueueEntry, checkCounts } = pullRequest
  const hasRunningChecks = checkCounts.pending > 0

  if (stateKey === 'merged') {
    return { stateKey, hasRunningChecks, signal: 'done', label: 'Merged' }
  }

  if (stateKey === 'closed') {
    return {
      stateKey,
      hasRunningChecks,
      signal: 'neutral',
      label: 'Closed without a merge'
    }
  }

  if (stateKey === 'queued' && mergeQueueEntry !== undefined) {
    const { signal } = MERGE_QUEUE_ENTRY_STATES[mergeQueueEntry.state]

    return {
      stateKey,
      hasRunningChecks,
      signal: signal === 'neutral' ? 'attention' : signal,
      label: `Queued, ${formatOrdinal(mergeQueueEntry.position)} in line`
    }
  }

  return { stateKey, hasRunningChecks, ...checksSummaryOf(checkCounts) }
}
