import {
  workerMetadataSchema,
  type BranchOfRepository,
  type WorkerMetadata
} from '@workcell/core'

const GITHUB_WEB_URL = 'https://github.com'

const PULL_REQUEST_LINK = new URLPattern({
  protocol: 'https',
  hostname: 'github.com',
  pathname: '/:owner/:repo/pull/:number'
})

export type PullRequestRef = { owner: string; repo: string; number: number }

export function pullRequestRefOf(url: string): PullRequestRef | undefined {
  const link = PULL_REQUEST_LINK.exec(url)?.pathname.groups

  if (
    link?.owner === undefined ||
    link.repo === undefined ||
    link.number === undefined
  ) {
    return undefined
  }

  return { owner: link.owner, repo: link.repo, number: Number(link.number) }
}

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
