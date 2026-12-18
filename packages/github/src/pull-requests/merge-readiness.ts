import type {
  MergeStateStatus,
  PullRequestReviewDecision
} from '@octokit/graphql-schema'
import type { WatchedPullRequest } from '#/api/watch-query.ts'
import type { PullRequestLines } from '#/prompts/github.ts'
import { mergeRequestOf } from './merge-request.ts'
import {
  END_TURN,
  isOneOf,
  post,
  wake,
  type EventOf
} from './pull-request-event.ts'
import { RED_STATES, type RedCheck, type ReviewGate } from './red-checks.ts'
import { statusesOf } from './running-checks.ts'

const REVIEW_DECISIONS_THAT_WAIT = new Set<PullRequestReviewDecision>([
  'REVIEW_REQUIRED',
  'CHANGES_REQUESTED'
])

const MERGE_STATES_THAT_MERGE = new Set<MergeStateStatus>([
  'CLEAN',
  'HAS_HOOKS'
])

function isGreen(
  { statusCheckRollup }: WatchedPullRequest,
  redChecks: readonly RedCheck[]
) {
  const state = statusCheckRollup?.state

  return (
    state === undefined ||
    state === 'SUCCESS' ||
    (isOneOf(RED_STATES, state) && redChecks.length === 0)
  )
}

function lastEjectionOf({ timelineItems }: WatchedPullRequest) {
  return timelineItems.nodes.findLast(({ __typename }) => {
    return __typename === 'RemovedFromMergeQueueEvent'
  })?.id
}

function isReady(
  pullRequest: WatchedPullRequest,
  redChecks: readonly RedCheck[]
) {
  const {
    mergeStateStatus,
    isDraft,
    isInMergeQueue,
    reviewDecision,
    reviewThreads
  } = pullRequest

  return (
    MERGE_STATES_THAT_MERGE.has(mergeStateStatus) &&
    isGreen(pullRequest, redChecks) &&
    !isDraft &&
    !isInMergeQueue &&
    !isOneOf(REVIEW_DECISIONS_THAT_WAIT, reviewDecision) &&
    reviewThreads.nodes.every(({ isResolved }) => {
      return isResolved
    })
  )
}

type ReadyParams = {
  repository: string
  redChecks: readonly RedCheck[]
  isAfterAGo: boolean
  starterId: string | undefined
  lines: PullRequestLines
}

export function readyEvents(
  pullRequest: WatchedPullRequest,
  { repository, redChecks, isAfterAGo, starterId, lines }: ReadyParams,
  eventOf: EventOf
) {
  if (!isReady(pullRequest, redChecks)) {
    return []
  }

  const { url, headRefOid } = pullRequest
  const lastEjection = lastEjectionOf(pullRequest)

  return [
    eventOf({
      kind: 'ready',
      id:
        lastEjection === undefined
          ? headRefOid
          : `${headRefOid}:${lastEjection}`,
      action: isAfterAGo
        ? post(lines.readyForAGo({ pullRequestUrl: url, starterId }))
        : { type: 'merge', request: mergeRequestOf(repository, pullRequest) }
    })
  ]
}

function reviewerLinksOf({ reviewRequests }: WatchedPullRequest) {
  return (reviewRequests?.nodes ?? []).flatMap((request) => {
    const reviewer = request?.requestedReviewer

    if (reviewer?.__typename === 'User') {
      return [`[${reviewer.login}](${reviewer.url})`]
    }

    return reviewer?.__typename === 'Team'
      ? [`[${reviewer.combinedSlug}](${reviewer.url})`]
      : []
  })
}

type ApprovalWaitParams = {
  redChecks: readonly RedCheck[]
  lines: PullRequestLines
}

export function approvalWaitEvents(
  pullRequest: WatchedPullRequest,
  { redChecks, lines }: ApprovalWaitParams,
  eventOf: EventOf
) {
  const { reviewDecision, headRefOid, url } = pullRequest

  return isGreen(pullRequest, redChecks) && reviewDecision === 'REVIEW_REQUIRED'
    ? [
        eventOf({
          kind: 'approval-wait',
          id: headRefOid,
          action: post(
            lines.approvalWait({
              pullRequestUrl: url,
              reviewers: reviewerLinksOf(pullRequest)
            })
          )
        })
      ]
    : []
}

export function reviewGateEvents(
  pullRequest: WatchedPullRequest,
  reviewGate: ReviewGate | undefined,
  eventOf: EventOf
) {
  const { headRefOid, url } = pullRequest
  const gate = statusesOf(pullRequest).find(({ context }) => {
    return context === reviewGate?.context
  })

  if (reviewGate === undefined || gate?.state !== 'PENDING') {
    return []
  }

  const description = gate.description ?? ''
  const waitsOnAnOwner = reviewGate.waitingDescriptions.some((start) => {
    return description.startsWith(start)
  })

  return waitsOnAnOwner
    ? [
        eventOf({
          kind: 'review-gate',
          id: `${headRefOid}:${description}`,
          action: wake(
            'followUp',
            `The ${reviewGate.context} of the pull request ${url} waits: ${description} No change in the code moves it. Say in one line which owner it waits for. ${END_TURN}`
          )
        })
      ]
    : []
}

export function mergeQueueEvents(
  { timelineItems, url }: WatchedPullRequest,
  lines: PullRequestLines,
  eventOf: EventOf
) {
  return timelineItems.nodes.map((item) => {
    return item.__typename === 'AddedToMergeQueueEvent'
      ? eventOf({
          kind: 'merge-queue-entry',
          id: item.id,
          action: post(lines.mergeQueueEntry(url))
        })
      : eventOf({
          kind: 'merge-queue-ejection',
          id: item.id,
          action: wake(
            'steer',
            `The merge queue ejected the pull request ${url}: ${item.reason ?? 'no reason given'}. Read the failed checks of the merge queue, then push a fix, or ask with the question tool when you cannot fix it. ${END_TURN}`
          )
        })
  })
}
