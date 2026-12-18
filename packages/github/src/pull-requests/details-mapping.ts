import type {
  CheckRunState,
  PullRequestReviewState as GithubReviewState,
  Maybe,
  MergeQueueEntryState,
  MergeStateStatus,
  PatchStatus,
  StatusState
} from '@octokit/graphql-schema'
import type {
  PullRequestCheck,
  PullRequestCheckCounts,
  PullRequestCheckState,
  PullRequestDetails,
  PullRequestFileStatus,
  PullRequestMergeQueueEntryState,
  PullRequestMergeStatus,
  PullRequestPerson,
  PullRequestReviewer,
  PullRequestReviewState
} from '@workcell/core'
import type { CheckRollup, DetailsNode, Person } from './details-query.ts'

const STATUS_STATES = {
  EXPECTED: 'pending',
  PENDING: 'pending',
  SUCCESS: 'success',
  FAILURE: 'failure',
  ERROR: 'failure'
} as const satisfies Record<StatusState, PullRequestCheckState>

const CHECK_RUN_STATES = {
  QUEUED: 'pending',
  PENDING: 'pending',
  WAITING: 'pending',
  IN_PROGRESS: 'pending',
  ACTION_REQUIRED: 'pending',
  SUCCESS: 'success',
  FAILURE: 'failure',
  TIMED_OUT: 'failure',
  STARTUP_FAILURE: 'failure',
  CANCELLED: 'cancelled',
  SKIPPED: 'skipped',
  NEUTRAL: 'neutral',
  STALE: 'neutral',
  COMPLETED: 'neutral'
} as const satisfies Record<CheckRunState, PullRequestCheckState>

const MERGE_QUEUE_ENTRY_STATES = {
  QUEUED: 'queued',
  AWAITING_CHECKS: 'awaiting-checks',
  MERGEABLE: 'mergeable',
  UNMERGEABLE: 'unmergeable',
  LOCKED: 'locked'
} as const satisfies Record<
  MergeQueueEntryState,
  PullRequestMergeQueueEntryState
>

const JOB_CONCLUSIONS = new Map<string, PullRequestCheckState>([
  ['success', 'success'],
  ['failure', 'failure'],
  ['timed_out', 'failure'],
  ['startup_failure', 'failure'],
  ['cancelled', 'cancelled'],
  ['skipped', 'skipped'],
  ['neutral', 'neutral'],
  ['stale', 'neutral'],
  ['action_required', 'pending']
])

const MERGE_STATUSES = {
  CLEAN: 'ready',
  HAS_HOOKS: 'ready',
  BLOCKED: 'blocked',
  UNSTABLE: 'checks-failing',
  DIRTY: 'conflicts',
  BEHIND: 'behind',
  DRAFT: 'blocked',
  UNKNOWN: 'unknown'
} as const satisfies Record<MergeStateStatus, PullRequestMergeStatus>

const REVIEW_STATES = new Map<GithubReviewState, PullRequestReviewState>([
  ['APPROVED', 'approved'],
  ['CHANGES_REQUESTED', 'changes-requested'],
  ['COMMENTED', 'commented']
])

export const FILE_STATUSES = {
  ADDED: 'added',
  DELETED: 'removed',
  MODIFIED: 'modified',
  RENAMED: 'renamed',
  COPIED: 'copied',
  CHANGED: 'changed'
} as const satisfies Record<PatchStatus, PullRequestFileStatus>

export function personOf(person: Person): PullRequestPerson | undefined {
  return person === null
    ? undefined
    : { name: person.login, avatarUrl: person.avatarUrl }
}

export function stateOf({
  state,
  isDraft
}: Pick<DetailsNode, 'state' | 'isDraft'>): PullRequestDetails['state'] {
  if (state === 'MERGED') {
    return 'merged'
  }

  if (state === 'CLOSED') {
    return 'closed'
  }

  return isDraft ? 'draft' : 'open'
}

export function jobStateOf(
  status: string,
  conclusion: string | null
): PullRequestCheckState {
  return status === 'completed'
    ? (JOB_CONCLUSIONS.get(conclusion ?? '') ?? 'neutral')
    : 'pending'
}

export function checkCountsOf(
  rollup: Maybe<CheckRollup> | undefined
): PullRequestCheckCounts {
  const checkRuns = (rollup?.contexts.checkRunCountsByState ?? []).map(
    ({ state, count }) => {
      return { state: CHECK_RUN_STATES[state], count }
    }
  )
  const statuses = (rollup?.contexts.statusContextCountsByState ?? []).map(
    ({ state, count }) => {
      return { state: STATUS_STATES[state], count }
    }
  )
  const counted = [...checkRuns, ...statuses]
  const countOf = (state: PullRequestCheckState) => {
    return counted
      .filter((stateCount) => {
        return stateCount.state === state
      })
      .reduce((total, { count }) => {
        return total + count
      }, 0)
  }

  return {
    pending: countOf('pending'),
    success: countOf('success'),
    failure: countOf('failure'),
    cancelled: countOf('cancelled'),
    skipped: countOf('skipped'),
    neutral: countOf('neutral')
  }
}

export function mergeQueueEntryOf({ mergeQueueEntry }: DetailsNode) {
  return mergeQueueEntry === null
    ? undefined
    : {
        enqueuedAt: mergeQueueEntry.enqueuedAt,
        position: mergeQueueEntry.position,
        state: MERGE_QUEUE_ENTRY_STATES[mergeQueueEntry.state]
      }
}

export function reviewersOf({
  reviewRequests,
  latestReviews
}: DetailsNode): PullRequestReviewer[] {
  const reviewed = (latestReviews?.nodes ?? []).flatMap((review) => {
    const state = review === null ? undefined : REVIEW_STATES.get(review.state)
    const person = personOf(review?.author ?? null)

    return state === undefined || person === undefined
      ? []
      : [{ ...person, state }]
  })
  const requested = (reviewRequests?.nodes ?? []).flatMap(
    (request): PullRequestReviewer[] => {
      const reviewer = request?.requestedReviewer

      if (reviewer?.__typename === 'User') {
        return [
          {
            name: reviewer.login,
            avatarUrl: reviewer.avatarUrl,
            state: 'requested'
          }
        ]
      }

      return reviewer?.__typename === 'Team'
        ? [
            {
              name: reviewer.name,
              avatarUrl: reviewer.teamAvatarUrl ?? undefined,
              state: 'requested'
            }
          ]
        : []
    }
  )

  return [
    ...reviewed,
    ...requested.filter(({ name }) => {
      return !reviewed.some((reviewer) => {
        return reviewer.name === name
      })
    })
  ]
}

export function mergeStatusOf(node: DetailsNode) {
  return stateOf(node) === 'open'
    ? MERGE_STATUSES[node.mergeStateStatus]
    : undefined
}

type HeadCommit = DetailsNode['commits']['nodes'][number]['commit'] | undefined

export function hasCheckRunsOf(commit: HeadCommit) {
  return (commit?.statusCheckRollup?.contexts.checkRunCountsByState ?? []).some(
    ({ count }) => {
      return count > 0
    }
  )
}

export function statusesOf(commit: HeadCommit) {
  return (commit?.status?.contexts ?? []).map(
    ({ context, state, targetUrl, description }): PullRequestCheck => {
      return {
        name: context,
        state: STATUS_STATES[state],
        url: targetUrl ?? undefined,
        description: description ?? undefined
      }
    }
  )
}

export function mergeOf({ mergedAt, mergedBy, mergeCommit }: DetailsNode) {
  return mergedAt === null
    ? undefined
    : {
        mergedAt,
        mergedBy: personOf(mergedBy),
        commit: mergeCommit?.oid
      }
}

export function closedAtOf({ state, closedAt }: DetailsNode) {
  return state === 'CLOSED' && closedAt !== null ? closedAt : undefined
}
