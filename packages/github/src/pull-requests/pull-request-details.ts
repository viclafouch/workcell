import type {
  PullRequestCheck,
  PullRequestDetails,
  PullRequests
} from '@workcell/core'
import {
  dataOnNotFound,
  undefinedOnStatus,
  type GithubOctokit
} from '#/api/github-octokit.ts'
import {
  checkCountsOf,
  closedAtOf,
  FILE_STATUSES,
  hasCheckRunsOf,
  jobStateOf,
  mergeOf,
  mergeQueueEntryOf,
  mergeStatusOf,
  personOf,
  reviewersOf,
  stateOf,
  statusesOf
} from './details-mapping.ts'
import { PULL_REQUEST_QUERY, type DetailsData } from './details-query.ts'
import { GITHUB_MARK } from './github-mark.ts'
import { githubBranchUrl, githubRepositoryUrl } from './pull-request-url.ts'

const ACTIONS_PAGE_SIZE = 100

const NOT_FOUND_STATUS = 404

const FORBIDDEN_STATUS = 403

const PULL_REQUEST_LINK = new URLPattern({
  protocol: 'https',
  hostname: 'github.com',
  pathname: '/:owner/:repo/pull/:number'
})

type PullRequestRef = { owner: string; repo: string; number: number }

function refOf(url: string): PullRequestRef | undefined {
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

export function githubPullRequests(octokit: GithubOctokit): PullRequests {
  const readNode = async ({ owner, repo, number }: PullRequestRef) => {
    const { repository } = await dataOnNotFound(
      octokit.graphql<DetailsData>(PULL_REQUEST_QUERY, {
        owner,
        name: repo,
        number
      })
    )

    return repository?.pullRequest ?? null
  }

  const readActionsChecks = async (
    { owner, repo }: PullRequestRef,
    headSha: string
  ): Promise<PullRequestCheck[]> => {
    const workflowRuns = await undefinedOnStatus(
      FORBIDDEN_STATUS,
      octokit.paginate('GET /repos/{owner}/{repo}/actions/runs', {
        owner,
        repo,
        head_sha: headSha,
        per_page: ACTIONS_PAGE_SIZE
      })
    )

    if (workflowRuns === undefined) {
      return []
    }

    const newestFirst = workflowRuns.toSorted((first, second) => {
      return Number(second.id) - Number(first.id)
    })
    const runs = await Promise.all(
      newestFirst.map(async (run, index) => {
        const jobs = await octokit.paginate(
          'GET /repos/{owner}/{repo}/actions/runs/{run_id}/jobs',
          {
            owner,
            repo,
            run_id: Number(run.id),
            filter: 'all',
            per_page: ACTIONS_PAGE_SIZE
          }
        )
        const isLatestOfItsWorkflow =
          newestFirst.findIndex(({ workflow_id, event }) => {
            return workflow_id === run.workflow_id && event === run.event
          }) === index
        const shown = isLatestOfItsWorkflow
          ? jobs.filter(({ run_attempt }) => {
              return run_attempt === run.run_attempt
            })
          : []

        return shown.map(({ name, status, conclusion, html_url }) => {
          return {
            name,
            state: jobStateOf(status, conclusion),
            url: html_url ?? undefined
          }
        })
      })
    )

    return runs.toReversed().flat()
  }

  const read = async (url: string): Promise<PullRequestDetails | null> => {
    const ref = refOf(url)

    if (ref === undefined) {
      return null
    }

    const node = await readNode(ref)

    if (node === null) {
      return null
    }

    const [{ commit } = { commit: undefined }] = node.commits.nodes
    const jobs = hasCheckRunsOf(commit)
      ? await readActionsChecks(ref, node.headRefOid)
      : []

    return {
      key: `#${node.number}`,
      title: node.title,
      url: node.url,
      description: node.body,
      state: stateOf(node),
      author: personOf(node.author),
      assignees: node.assignees.nodes.map((person) => {
        return { name: person.login, avatarUrl: person.avatarUrl }
      }),
      labels: (node.labels?.nodes ?? []).map(({ name, color }) => {
        return { name, color: `#${color}` }
      }),
      reviewers: reviewersOf(node),
      base: node.baseRefName,
      head: node.headRefName,
      headCommit: node.headRefOid,
      commitCount: node.commitCount.totalCount,
      commentCount: node.comments.totalCount,
      updatedAt: node.updatedAt,
      mergeQueueEntry: mergeQueueEntryOf(node),
      mergeStatus: mergeStatusOf(node),
      additions: node.additions,
      deletions: node.deletions,
      checks: [...statusesOf(commit), ...jobs],
      checkCounts: checkCountsOf(commit?.statusCheckRollup),
      files: (node.files?.nodes ?? []).map(
        ({ path, changeType, additions, deletions }) => {
          return {
            path,
            status: FILE_STATUSES[changeType],
            additions,
            deletions
          }
        }
      ),
      fileCount: node.changedFiles,
      merge: mergeOf(node),
      closedAt: closedAtOf(node)
    }
  }

  const diff = async (url: string) => {
    const ref = refOf(url)

    if (ref === undefined) {
      return null
    }

    const found = await undefinedOnStatus(
      NOT_FOUND_STATUS,
      octokit.request('GET /repos/{owner}/{repo}/pulls/{pull_number}', {
        owner: ref.owner,
        repo: ref.repo,
        pull_number: ref.number,
        mediaType: { format: 'diff' }
      })
    )

    if (found === undefined) {
      return null
    }

    if (typeof found.data !== 'string') {
      throw new TypeError(`GitHub answered the diff of ${url} with no diff.`)
    }

    return found.data
  }

  return {
    mark: GITHUB_MARK,
    read,
    diff,
    repositoryUrl: githubRepositoryUrl,
    branchUrl: githubBranchUrl
  }
}
