import type { WatchedPullRequest } from '#/api/github-api.ts'

const MERGE_METHODS = {
  SQUASH: { flag: '--squash', setting: 'squashMergeAllowed' },
  REBASE: { flag: '--rebase', setting: 'rebaseMergeAllowed' },
  MERGE: { flag: '--merge', setting: 'mergeCommitAllowed' }
} as const

type MergeMethod = keyof typeof MERGE_METHODS

const MERGE_METHOD_ORDER: readonly MergeMethod[] = ['SQUASH', 'REBASE', 'MERGE']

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

function isAllowed(method: MergeMethod, pullRequest: WatchedPullRequest) {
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
    return (
      rule?.parameters?.allowedMergeMethods?.some((allowed) => {
        return allowed.toUpperCase() === method
      }) ?? true
    )
  })
}

function mergeMethodOf(pullRequest: WatchedPullRequest): MergeMethod {
  const viewerDefault =
    pullRequest.baseRepository?.viewerDefaultMergeMethod ?? 'MERGE'

  return (
    [viewerDefault, ...MERGE_METHOD_ORDER].find((method) => {
      return isAllowed(method, pullRequest)
    }) ?? viewerDefault
  )
}

export function mergeCommandOf(pullRequest: WatchedPullRequest) {
  const { url, headRefOid, isMergeQueueEnabled } = pullRequest
  const methodFlags = isMergeQueueEnabled
    ? []
    : [MERGE_METHODS[mergeMethodOf(pullRequest)].flag]

  return [
    'gh pr merge',
    url,
    ...methodFlags,
    '--match-head-commit',
    headRefOid
  ].join(' ')
}
