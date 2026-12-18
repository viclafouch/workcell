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
  PullRequestReviewThread,
  RefUpdateRule,
  RemovedFromMergeQueueEvent,
  Repository,
  RepositoryRule,
  StatusCheckRollup,
  StatusCheckRollupContextConnection,
  Team,
  User
} from '@octokit/graphql-schema'
import { splitRepository } from './github-octokit.ts'

export const FIELDS_A_TOKEN_MAY_HIDE = ['branchProtectionRule']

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

export type WatchData = { viewer: Pick<User, 'login'> } & Record<
  `pr${number}`,
  Maybe<PullRequestSelection>
>

export type PullRequestHeadRef = { repository: string; branch: string }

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

export function watchQuery(heads: readonly PullRequestHead[]) {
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

export function readOf(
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
