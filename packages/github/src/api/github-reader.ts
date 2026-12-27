import type { Maybe, PullRequest, Repository } from '@octokit/graphql-schema'
import { splitRepository, type GithubOctokit } from './github-octokit.ts'
import { pullRequestRefOf } from './pull-request-ref.ts'
import type { PullRequestHeadRef } from './watch-query.ts'

const REVIEW_THREAD_QUERY = `query ReviewThread($id: ID!) {
  node(id: $id) {
    ... on PullRequestReviewThread {
      pullRequest { number repository { nameWithOwner } }
    }
  }
}`

type ReviewThreadData = {
  node: Maybe<{
    pullRequest?: Pick<PullRequest, 'number'> & {
      repository: Pick<Repository, 'nameWithOwner'>
    }
  }>
}

export function createGithubReader(octokit: GithubOctokit) {
  const openPullRequestOf = async ({
    repository,
    branch
  }: PullRequestHeadRef) => {
    const { owner, repo } = splitRepository(repository)
    const { data } = await octokit.request('GET /repos/{owner}/{repo}/pulls', {
      owner,
      repo,
      state: 'open',
      head: `${owner}:${branch}`,
      per_page: 1
    })

    const [open] = data

    return open === undefined
      ? undefined
      : { url: open.html_url, number: open.number }
  }

  const reviewThreadPullRequest = async (threadId: string) => {
    const { node } = await octokit.graphql<ReviewThreadData>(
      REVIEW_THREAD_QUERY,
      { id: threadId }
    )
    const pullRequest = node?.pullRequest

    return pullRequest === undefined
      ? undefined
      : {
          repository: pullRequest.repository.nameWithOwner,
          number: pullRequest.number
        }
  }

  const readMergedChange = async (pullRequestUrl: string) => {
    const ref = pullRequestRefOf(pullRequestUrl)

    if (ref === undefined) {
      throw new Error(`${pullRequestUrl} names no GitHub pull request.`)
    }

    const { owner, repo, number } = ref
    const { data: pullRequest } = await octokit.request(
      'GET /repos/{owner}/{repo}/pulls/{pull_number}',
      { owner, repo, pull_number: number }
    )

    if (!pullRequest.merged || pullRequest.merge_commit_sha === null) {
      return
    }

    const mergeCommit = pullRequest.merge_commit_sha
    const { data: merged } = await octokit.request(
      'GET /repos/{owner}/{repo}/commits/{ref}',
      { owner, repo, ref: mergeCommit }
    )
    const [base] = merged.parents

    if (base === undefined) {
      throw new Error(`The merge commit ${mergeCommit} has no parent.`)
    }

    const { data: diff } = await octokit.request(
      'GET /repos/{owner}/{repo}/compare/{basehead}',
      {
        owner,
        repo,
        basehead: `${base.sha}...${mergeCommit}`,
        mediaType: { format: 'diff' }
      }
    )

    if (typeof diff !== 'string') {
      throw new TypeError(
        `GitHub answered the compare of ${pullRequestUrl} with no diff.`
      )
    }

    return { baseCommit: base.sha, diff }
  }

  return { readMergedChange, openPullRequestOf, reviewThreadPullRequest }
}

export type GithubReader = ReturnType<typeof createGithubReader>
