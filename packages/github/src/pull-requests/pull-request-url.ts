import {
  workerMetadataSchema,
  type BranchOfRepository,
  type WorkerMetadata
} from '@workcell/core'

const GITHUB_WEB_URL = 'https://github.com'

export function githubRepositoryUrl(repository: string) {
  return `${GITHUB_WEB_URL}/${repository}`
}

export function githubBranchUrl({ repository, branch }: BranchOfRepository) {
  const path = branch.split('/').map(encodeURIComponent).join('/')

  return `${githubRepositoryUrl(repository)}/tree/${path}`
}

function branchPullRequestsUrl({ repository, branch }: BranchOfRepository) {
  return `${githubRepositoryUrl(repository)}/pulls?q=${encodeURIComponent(`is:pr head:${branch}`)}`
}

export function pullRequestUrlOf(metadata: WorkerMetadata) {
  const { repository, branch, pullRequest } =
    workerMetadataSchema.parse(metadata)

  if (pullRequest !== undefined) {
    return pullRequest
  }

  return branch === undefined
    ? undefined
    : branchPullRequestsUrl({ repository, branch })
}
