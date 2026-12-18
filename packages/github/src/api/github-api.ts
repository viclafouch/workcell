import {
  dataOnNotFound,
  splitRepository,
  undefinedOnStatus,
  type GithubOctokit
} from './github-octokit.ts'
import {
  answerOfAFailedMerge,
  asyncMergeOf,
  NOT_FOUND_STATUS,
  type AsyncMerge,
  type ReadMergeParams,
  type RequestMergeParams
} from './merge-api.ts'
import {
  FIELDS_A_TOKEN_MAY_HIDE,
  readOf,
  watchQuery,
  type PullRequestHead,
  type WatchData
} from './watch-query.ts'

const ACTIONS_PAGE_SIZE = 100

const RUN_CONCLUSIONS_WITHOUT_FAILURE = new Set([
  'success',
  'neutral',
  'skipped'
])

const FAILED_JOB_CONCLUSIONS = new Set(['failure', 'timed_out'])

type ReadFailedJobsParams = { repository: string; headSha: string }

export type FailedJob = { name: string; url: string }

export function createGithubApi(octokit: GithubOctokit) {
  const readPullRequests = async (heads: readonly PullRequestHead[]) => {
    const { query, variables } = watchQuery(heads)
    const data = await dataOnNotFound(
      octokit.graphql<WatchData>(query, variables),
      FIELDS_A_TOKEN_MAY_HIDE
    )

    return {
      viewerLogin: data.viewer.login,
      reads: heads.map((_, index) => {
        return readOf(data[`pr${index}`])
      })
    }
  }

  const readFailedJobs = async ({
    repository,
    headSha
  }: ReadFailedJobsParams): Promise<FailedJob[]> => {
    const { owner, repo } = splitRepository(repository)
    const workflowRuns = await octokit.paginate(
      'GET /repos/{owner}/{repo}/actions/runs',
      {
        owner,
        repo,
        head_sha: headSha,
        exclude_pull_requests: true,
        per_page: ACTIONS_PAGE_SIZE
      }
    )
    const newestFirst = workflowRuns.toSorted((first, second) => {
      return Number(second.id) - Number(first.id)
    })
    const latestRuns = newestFirst.filter((run, index) => {
      return (
        newestFirst.findIndex(({ workflow_id, event }) => {
          return workflow_id === run.workflow_id && event === run.event
        }) === index
      )
    })
    const runsToRead = latestRuns.filter(({ conclusion }) => {
      return !RUN_CONCLUSIONS_WITHOUT_FAILURE.has(conclusion ?? '')
    })
    const jobsOfRuns = await Promise.all(
      runsToRead.map(({ id }) => {
        return octokit.paginate(
          'GET /repos/{owner}/{repo}/actions/runs/{run_id}/jobs',
          {
            owner,
            repo,
            run_id: Number(id),
            filter: 'latest',
            per_page: ACTIONS_PAGE_SIZE
          }
        )
      })
    )

    return jobsOfRuns
      .flat()
      .filter(({ conclusion }) => {
        return FAILED_JOB_CONCLUSIONS.has(conclusion ?? '')
      })
      .flatMap(({ name: jobName, html_url }) => {
        return html_url === null ? [] : [{ name: jobName, url: html_url }]
      })
  }

  const requestMerge = async ({
    repository,
    number,
    sha,
    mergeMethod
  }: RequestMergeParams): Promise<AsyncMerge> => {
    const { owner, repo } = splitRepository(repository)

    try {
      const { data } = await octokit.request(
        'PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge-async',
        {
          owner,
          repo,
          pull_number: number,
          sha,
          ...(mergeMethod === undefined ? {} : { merge_method: mergeMethod }),
          request: { retries: 0 }
        }
      )

      return asyncMergeOf(data)
    } catch (error) {
      const answer = answerOfAFailedMerge(error)

      if (answer === undefined) {
        throw error
      }

      return answer
    }
  }

  const readMerge = async ({ repository, number, uuid }: ReadMergeParams) => {
    const { owner, repo } = splitRepository(repository)
    const answer = await undefinedOnStatus(
      NOT_FOUND_STATUS,
      octokit.request(
        'GET /repos/{owner}/{repo}/pulls/{pull_number}/merge-async/{uuid}',
        { owner, repo, pull_number: number, uuid }
      )
    )

    return answer === undefined ? undefined : asyncMergeOf(answer.data)
  }

  return { readPullRequests, readFailedJobs, requestMerge, readMerge }
}

export type GithubApi = ReturnType<typeof createGithubApi>
