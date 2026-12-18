import type { CheckRunState } from '@octokit/graphql-schema'
import type { StatusContext, WatchedPullRequest } from '#/api/watch-query.ts'
import type { ReviewGate } from './red-checks.ts'

const RUNNING_CHECK_RUN_STATES = new Set<CheckRunState>([
  'QUEUED',
  'IN_PROGRESS',
  'PENDING',
  'WAITING'
])

export function statusesOf({ commits }: WatchedPullRequest): StatusContext[] {
  return commits.nodes.flatMap(({ commit }) => {
    return commit.status?.contexts ?? []
  })
}

export function hasRunningChecks(
  pullRequest: WatchedPullRequest,
  reviewGate: ReviewGate | undefined
) {
  const isRunningRun = (
    pullRequest.statusCheckRollup?.contexts.checkRunCountsByState ?? []
  ).some(({ state, count }) => {
    return count > 0 && RUNNING_CHECK_RUN_STATES.has(state)
  })

  return (
    isRunningRun ||
    statusesOf(pullRequest).some(({ context, state }) => {
      return state === 'PENDING' && context !== reviewGate?.context
    })
  )
}
