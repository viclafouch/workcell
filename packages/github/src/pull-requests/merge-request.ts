import type { PullRequestMergeMethod } from '@octokit/graphql-schema'
import type { RequestMergeParams } from '#/api/merge-api.ts'
import type { WatchedPullRequest } from '#/api/watch-query.ts'

const MERGE_METHODS = {
  SQUASH: { name: 'squash', setting: 'squashMergeAllowed' },
  REBASE: { name: 'rebase', setting: 'rebaseMergeAllowed' },
  MERGE: { name: 'merge', setting: 'mergeCommitAllowed' }
} as const satisfies Record<PullRequestMergeMethod, unknown>

const MERGE_METHOD_ORDER: readonly PullRequestMergeMethod[] = [
  'SQUASH',
  'REBASE',
  'MERGE'
]

function rulesOf({ baseRef }: WatchedPullRequest) {
  return baseRef?.rules?.nodes ?? []
}

function requiresLinearHistory(pullRequest: WatchedPullRequest) {
  const { baseRef } = pullRequest

  return (
    baseRef?.branchProtectionRule?.requiresLinearHistory === true ||
    baseRef?.refUpdateRule?.requiresLinearHistory === true ||
    rulesOf(pullRequest).some((rule) => {
      return rule?.type === 'REQUIRED_LINEAR_HISTORY'
    })
  )
}

function isAllowed(
  method: PullRequestMergeMethod,
  pullRequest: WatchedPullRequest
) {
  const { baseRepository } = pullRequest

  if (
    baseRepository !== null &&
    !baseRepository[MERGE_METHODS[method].setting]
  ) {
    return false
  }

  if (method === 'MERGE' && requiresLinearHistory(pullRequest)) {
    return false
  }

  return rulesOf(pullRequest).every((rule) => {
    return rule?.parameters?.allowedMergeMethods?.includes(method) ?? true
  })
}

function mergeMethodOf(
  pullRequest: WatchedPullRequest
): PullRequestMergeMethod {
  const viewerDefault =
    pullRequest.baseRepository?.viewerDefaultMergeMethod ?? 'MERGE'

  return (
    [viewerDefault, ...MERGE_METHOD_ORDER].find((method) => {
      return isAllowed(method, pullRequest)
    }) ?? viewerDefault
  )
}

export function mergeRequestOf(
  repository: string,
  pullRequest: WatchedPullRequest
): RequestMergeParams {
  const { number, headRefOid, isMergeQueueEnabled } = pullRequest
  const request = { repository, number, sha: headRefOid }

  return isMergeQueueEnabled
    ? request
    : {
        ...request,
        mergeMethod: MERGE_METHODS[mergeMethodOf(pullRequest)].name
      }
}
