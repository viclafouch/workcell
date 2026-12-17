import { z } from 'zod'
import type {
  Actor,
  AddedToMergeQueueEvent,
  Bot,
  BranchProtectionRule,
  CheckRunStateCount,
  EnterpriseUserAccount,
  StatusContext as GithubStatusContext,
  IssueComment,
  Mannequin,
  Maybe,
  Organization,
  PullRequest,
  PullRequestParameters,
  PullRequestReview,
  RefUpdateRule,
  Repository,
  RepositoryRule,
  Team,
  PullRequestReviewThread,
  RemovedFromMergeQueueEvent,
  StatusCheckRollup,
  StatusCheckRollupContextConnection,
  User
} from '@octokit/graphql-schema'
import { RequestError } from '@octokit/request-error'
import type { Endpoints } from '@octokit/types'
import {
  dataOnNotFound,
  splitRepository,
  undefinedOnStatus,
  type GithubOctokit
} from './github-octokit.ts'

const ACTIONS_PAGE_SIZE = 100

const FIELDS_A_TOKEN_MAY_HIDE = ['branchProtectionRule']

const RUN_CONCLUSIONS_WITHOUT_FAILURE = new Set([
  'success',
  'neutral',
  'skipped'
])

const FAILED_JOB_CONCLUSIONS = new Set(['failure', 'timed_out'])

const BAD_REQUEST_STATUS = 400

const FORBIDDEN_STATUS = 403

const NOT_FOUND_STATUS = 404

const CONFLICT_STATUS = 409

const UNPROCESSABLE_STATUS = 422

const MERGE_REFUSAL_STATUSES = new Set([
  BAD_REQUEST_STATUS,
  FORBIDDEN_STATUS,
  NOT_FOUND_STATUS,
  UNPROCESSABLE_STATUS
])

const errorMessageSchema = z.object({ message: z.string() })

const pendingMergeSchema = z.object({ details: z.object({ uuid: z.string() }) })

type AsyncMergeResult =
  Endpoints['PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge-async']['response']['data']

export type RequestMergeParams = {
  repository: string
  number: number
  sha: string
  mergeMethod?: 'merge' | 'squash' | 'rebase'
}

export type AsyncMerge =
  | { status: 'pending'; uuid: string | undefined }
  | { status: 'done' }
  | { status: 'refused'; cause: string }

type ReadMergeParams = { repository: string; number: number; uuid: string }

function asyncMergeOf(result: AsyncMergeResult): AsyncMerge {
  switch (result.status) {
    case 'pending': {
      return { status: 'pending', uuid: result.details.uuid }
    }
    case 'failed': {
      return { status: 'refused', cause: result.details.message }
    }
    case 'merged':
    case 'enqueued': {
      return { status: 'done' }
    }
  }
}

function isRateLimited({ response }: RequestError) {
  const headers = response?.headers

  return (
    headers?.['retry-after'] !== undefined ||
    headers?.['x-ratelimit-remaining'] === '0'
  )
}

function answerOfAFailedMerge(error: unknown): AsyncMerge | undefined {
  if (!(error instanceof RequestError) || isRateLimited(error)) {
    return
  }

  if (error.status === CONFLICT_STATUS) {
    const uuid = pendingMergeSchema.safeParse(error.response?.data).data
      ?.details.uuid

    return { status: 'pending', uuid }
  }

  return MERGE_REFUSAL_STATUSES.has(error.status)
    ? {
        status: 'refused',
        cause:
          errorMessageSchema.safeParse(error.response?.data).data?.message ??
          error.message
      }
    : undefined
}

type ActorKind = Bot | EnterpriseUserAccount | Mannequin | Organization | User

export type Author = Maybe<
  Pick<Actor, 'login'> & { avatarUrl?: string } & Required<
      Pick<ActorKind, '__typename'>
    >
>

export type StatusContext = Pick<
  GithubStatusContext,
  'id' | 'context' | 'state' | 'description'
> & { targetUrl: string | null }

type Comment = Pick<IssueComment, 'id'> & {
  url: string
  createdAt: string
  author: Author
}

export type PushedCommit = {
  oid: string
  url: string
  messageHeadline: string
  message: string
  committedDate: string
  author: Maybe<{
    name: string | null
    user: Maybe<{ login: string; avatarUrl?: string }>
  }>
}

type TimelineItem =
  | Required<Pick<AddedToMergeQueueEvent, '__typename' | 'id'>>
  | (Required<Pick<RemovedFromMergeQueueEvent, '__typename' | 'id'>> &
      Pick<RemovedFromMergeQueueEvent, 'reason'>)

type BaseRefRule = Pick<RepositoryRule, 'type'> & {
  parameters: Maybe<Pick<PullRequestParameters, 'allowedMergeMethods'>>
}

type RequestedReviewer =
  | Required<Pick<User, '__typename' | 'login' | 'url'>>
  | Required<Pick<Team, '__typename' | 'combinedSlug' | 'url'>>
  | Required<Pick<Bot | Mannequin, '__typename'>>

export type WatchedPullRequest = Pick<
  PullRequest,
  | 'number'
  | 'merged'
  | 'closed'
  | 'mergeable'
  | 'isDraft'
  | 'mergeStateStatus'
  | 'isInMergeQueue'
  | 'isMergeQueueEnabled'
  | 'reviewDecision'
> & {
  updatedAt: string
  mergeQueueEntry?: Maybe<{ position: number; state: string }>
  baseRepository: Maybe<
    Pick<
      Repository,
      | 'viewerDefaultMergeMethod'
      | 'mergeCommitAllowed'
      | 'squashMergeAllowed'
      | 'rebaseMergeAllowed'
    >
  >
  baseRef: Maybe<{
    rules: Maybe<{ nodes: Maybe<BaseRefRule>[] | null }>
    branchProtectionRule: Maybe<
      Pick<BranchProtectionRule, 'requiresLinearHistory'>
    >
    refUpdateRule: Maybe<Pick<RefUpdateRule, 'requiresLinearHistory'>>
  }>
  reviewRequests: Maybe<{
    nodes: Maybe<{ requestedReviewer: Maybe<RequestedReviewer> }>[] | null
  }>
  url: string
  headRefOid: string
  mergeCommit: Maybe<{ oid: string }>
  statusCheckRollup: Maybe<
    Pick<StatusCheckRollup, 'state'> & {
      contexts: Pick<
        StatusCheckRollupContextConnection,
        'checkRunCountsByState'
      > & {
        checkRunCountsByState: Maybe<
          Pick<CheckRunStateCount, 'state' | 'count'>[]
        >
      }
    }
  >
  commits: {
    nodes: {
      commit: {
        committedDate: string
        status: Maybe<{ contexts: StatusContext[] }>
      }
    }[]
  }
  history: { nodes: { commit: PushedCommit }[] }
  mergedBy: Maybe<Pick<Actor, 'login'> & { avatarUrl?: string }>
  mergedAt: string | null
  reviewThreads: {
    nodes: (Pick<PullRequestReviewThread, 'isResolved'> & {
      comments: { nodes: Comment[] }
    })[]
  }
  comments: { nodes: Comment[] }
  reviews: {
    nodes: (Comment & Pick<PullRequestReview, 'state' | 'body'>)[]
  }
  timelineItems: { nodes: TimelineItem[] }
}

type PullRequestSelection =
  | {
      pullRequests: { nodes: (Pick<PullRequest, 'number'> & { url: string })[] }
    }
  | { pullRequest: WatchedPullRequest | null }

type WatchData = { viewer: Pick<User, 'login'> } & Record<
  `pr${number}`,
  Maybe<PullRequestSelection>
>

export type PullRequestHeadRef = { repository: string; branch: string }

type ReadFailedJobsParams = { repository: string; headSha: string }

export type FailedJob = { name: string; url: string }

export type PullRequestHead = {
  repository: string
  branch: string
  number: number | undefined
}

export type PullRequestRead =
  | { found: false }
  | {
      found: true
      number: number
      url: string
      pullRequest: WatchedPullRequest | undefined
    }

const WATCHED_PULL_REQUEST_FIELDS = `number url merged closed mergeable headRefOid updatedAt
      isDraft mergeStateStatus isInMergeQueue isMergeQueueEnabled reviewDecision
      mergeQueueEntry { position state }
      baseRepository { viewerDefaultMergeMethod mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed }
      baseRef {
        rules(first: 100) { nodes { type parameters { ... on PullRequestParameters { allowedMergeMethods } } } }
        branchProtectionRule { requiresLinearHistory }
        refUpdateRule { requiresLinearHistory }
      }
      reviewRequests(first: 20) {
        nodes { requestedReviewer { __typename ... on User { login url } ... on Team { combinedSlug url } } }
      }
      mergeCommit { oid }
      statusCheckRollup { state contexts { checkRunCountsByState { state count } } }
      commits(last: 1) {
        nodes { commit { committedDate status { contexts { id context state description targetUrl } } } }
      }
      history: commits(last: 100) {
        nodes { commit { oid url messageHeadline message committedDate author { name user { login avatarUrl } } } }
      }
      mergedBy { login avatarUrl }
      mergedAt
      reviewThreads(last: 50) {
        nodes { isResolved comments(last: 20) { nodes { id url createdAt author { __typename login avatarUrl } } } }
      }
      comments(last: 50) { nodes { id url createdAt author { __typename login avatarUrl } } }
      reviews(last: 30) { nodes { id url createdAt state body author { __typename login avatarUrl } } }
      timelineItems(last: 20, itemTypes: [ADDED_TO_MERGE_QUEUE_EVENT, REMOVED_FROM_MERGE_QUEUE_EVENT]) {
        nodes {
          __typename
          ... on AddedToMergeQueueEvent { id }
          ... on RemovedFromMergeQueueEvent { id reason }
        }
      }`

function watchQuery(heads: readonly PullRequestHead[]) {
  const declarations: string[] = []
  const selections: string[] = []
  const variables: Record<string, unknown> = {}

  for (const [index, { repository, branch, number }] of heads.entries()) {
    const { owner, repo } = splitRepository(repository)
    variables[`owner${index}`] = owner
    variables[`name${index}`] = repo
    declarations.push(`$owner${index}: String!`, `$name${index}: String!`)

    if (number === undefined) {
      variables[`branch${index}`] = branch
      declarations.push(`$branch${index}: String!`)
      selections.push(`pr${index}: repository(owner: $owner${index}, name: $name${index}) {
    pullRequests(headRefName: $branch${index}, first: 1, states: [OPEN, MERGED], orderBy: { field: CREATED_AT, direction: DESC }) { nodes { number url } }
  }`)
    } else {
      variables[`number${index}`] = number
      declarations.push(`$number${index}: Int!`)
      selections.push(`pr${index}: repository(owner: $owner${index}, name: $name${index}) {
    pullRequest(number: $number${index}) { ${WATCHED_PULL_REQUEST_FIELDS} }
  }`)
    }
  }

  return {
    query: `query WatchedPullRequests(${declarations.join(', ')}) {
  viewer { login }
  ${selections.join('\n  ')}
}`,
    variables
  }
}

function readOf(
  selection: Maybe<PullRequestSelection> | undefined
): PullRequestRead {
  if (
    selection !== undefined &&
    selection !== null &&
    'pullRequests' in selection
  ) {
    const [found] = selection.pullRequests.nodes

    return found === undefined
      ? { found: false }
      : { found: true, ...found, pullRequest: undefined }
  }

  const pullRequest = selection?.pullRequest ?? null

  return pullRequest === null
    ? { found: false }
    : {
        found: true,
        number: pullRequest.number,
        url: pullRequest.url,
        pullRequest
      }
}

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
