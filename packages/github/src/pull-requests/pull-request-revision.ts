import { hash } from 'node:crypto'
import type { WatchedPullRequest } from '#/api/watch-query.ts'

export function revisionOf({
  headRefOid,
  updatedAt,
  merged,
  closed,
  isDraft,
  mergeStateStatus,
  reviewDecision,
  isInMergeQueue,
  mergeQueueEntry,
  statusCheckRollup,
  commits
}: WatchedPullRequest) {
  const statuses = commits.nodes.flatMap(({ commit }) => {
    return (commit.status?.contexts ?? []).map(({ context, state }) => {
      return [context, state]
    })
  })
  const facts = [
    headRefOid,
    updatedAt,
    merged,
    closed,
    isDraft,
    mergeStateStatus,
    reviewDecision,
    isInMergeQueue,
    mergeQueueEntry?.position,
    mergeQueueEntry?.state,
    statusCheckRollup?.state,
    statusCheckRollup?.contexts.checkRunCountsByState,
    statuses
  ]

  return hash('sha256', JSON.stringify(facts), { outputEncoding: 'base64url' })
}
