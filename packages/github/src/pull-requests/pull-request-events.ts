import type { FailedJob } from '#/api/github-api.ts'
import type { WatchedPullRequest } from '#/api/watch-query.ts'
import { PULL_REQUEST_LINES, type PullRequestLines } from '#/prompts/github.ts'
import { commentEvents } from './comment-events.ts'
import type { HostMerge } from './merge-metadata.ts'
import {
  approvalWaitEvents,
  mergeQueueEvents,
  readyEvents,
  reviewGateEvents
} from './merge-readiness.ts'
import { handMergeOf, personCommitEvents } from './person-interventions.ts'
import {
  END_TURN,
  wake,
  type EventOf,
  type PullRequestEvent
} from './pull-request-event.ts'
import { mergeOutcome } from './pull-request-people.ts'
import {
  currentRedChecks,
  redCheckEvents,
  type RedRounds,
  type ReviewGate
} from './red-checks.ts'

type PullRequestEventsParams = {
  repository: string
  pullRequest: WatchedPullRequest
  viewerLogin: string
  subject?: string
  lines?: PullRequestLines
  reviewGate?: ReviewGate
  failedJobs?: readonly FailedJob[]
  personChecks?: readonly string[]
  redRounds?: RedRounds
  isAfterAGo?: boolean
  mergeRefusal?: string
  starterId?: string
  workerName?: string
  hostMerge?: HostMerge
}

function stateEvents(
  {
    repository,
    pullRequest,
    viewerLogin,
    subject,
    lines = PULL_REQUEST_LINES,
    reviewGate,
    failedJobs = [],
    personChecks = [],
    redRounds,
    isAfterAGo = false,
    mergeRefusal,
    starterId,
    hostMerge
  }: PullRequestEventsParams,
  eventOf: EventOf
): PullRequestEvent[] {
  const { url, merged, closed, mergeCommit, mergeable, headRefOid } =
    pullRequest

  if (merged) {
    const mergeId = mergeCommit?.oid ?? headRefOid
    const handMerge = handMergeOf({ pullRequest, mergeId, hostMerge })

    return [
      eventOf({
        kind: 'merged',
        id: mergeId,
        action: {
          type: 'finish',
          report: lines.merged({ pullRequestUrl: url, subject }),
          outcome: mergeOutcome(pullRequest, viewerLogin),
          ...(handMerge === undefined ? {} : { intervention: handMerge })
        }
      })
    ]
  }

  if (closed) {
    return [
      eventOf({
        kind: 'closed',
        id: headRefOid,
        action: {
          type: 'finish',
          report: lines.closed({ pullRequestUrl: url, subject }),
          outcome: {
            value: 'manual',
            cause: 'A person closed the pull request unmerged.'
          }
        }
      })
    ]
  }

  if (mergeRefusal !== undefined) {
    return [
      eventOf({
        kind: 'merge-refused',
        id: headRefOid,
        action: {
          type: 'finish',
          report: lines.mergeRefused({
            pullRequestUrl: url,
            subject,
            cause: mergeRefusal,
            starterId
          }),
          outcome: {
            value: 'blocked',
            cause: `GitHub refused the merge: ${mergeRefusal}`
          }
        }
      })
    ]
  }

  const conflictEvents =
    mergeable === 'CONFLICTING'
      ? [
          eventOf({
            kind: 'conflict',
            id: headRefOid,
            action: wake(
              'steer',
              `The pull request ${url} has a conflict with its base branch. Merge the base branch into your branch, solve the conflict, run the checks of the files you touched, and push. ${END_TURN}`
            )
          })
        ]
      : []

  const redChecks = currentRedChecks(pullRequest, reviewGate, failedJobs)

  return [
    ...redCheckEvents(
      pullRequest,
      { redChecks, personChecks, lines, redRounds, reviewGate },
      eventOf
    ),
    ...readyEvents(
      pullRequest,
      { repository, redChecks, isAfterAGo, starterId, lines },
      eventOf
    ),
    ...approvalWaitEvents(pullRequest, { redChecks, lines }, eventOf),
    ...commentEvents(pullRequest, viewerLogin, eventOf),
    ...conflictEvents,
    ...reviewGateEvents(pullRequest, reviewGate, eventOf),
    ...mergeQueueEvents(pullRequest, lines, eventOf)
  ]
}

export function pullRequestEvents(
  params: PullRequestEventsParams
): PullRequestEvent[] {
  const { repository, pullRequest, workerName } = params
  const eventOf: EventOf = ({ kind, id, action, redRound }) => {
    return {
      kind,
      inputId: `github:${repository}#${pullRequest.number}:${kind}:${id}`,
      action,
      ...(redRound === undefined ? {} : { redRound })
    }
  }

  return [
    ...personCommitEvents(pullRequest, workerName, eventOf),
    ...stateEvents(params, eventOf)
  ]
}
