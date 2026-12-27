const PULL_REQUEST_LINK = new URLPattern({
  protocol: 'https',
  hostname: 'github.com',
  pathname: '/:owner/:repo/pull/:number(\\d+)'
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
