import type {
  Actor,
  Bot,
  CheckRunStateCount,
  PullRequestReviewState as GithubReviewState,
  IssueCommentConnection,
  Label,
  Mannequin,
  Maybe,
  MergeQueueEntry,
  PullRequest,
  PullRequestChangedFile,
  PullRequestCommitConnection,
  StatusContext,
  StatusContextStateCount,
  Team,
  User
} from '@octokit/graphql-schema'

const FILES_SHOWN = 100

const PEOPLE_SHOWN = 20

export const PULL_REQUEST_QUERY = `query PullRequestDetails($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      number title body url state isDraft mergedAt closedAt updatedAt mergeStateStatus
      mergeQueueEntry { enqueuedAt position state }
      comments { totalCount }
      mergedBy { login avatarUrl }
      mergeCommit { oid }
      author { login avatarUrl }
      assignees(first: ${PEOPLE_SHOWN}) { nodes { login avatarUrl } }
      labels(first: ${PEOPLE_SHOWN}) { nodes { name color } }
      reviewRequests(first: ${PEOPLE_SHOWN}) {
        nodes {
          requestedReviewer {
            __typename
            ... on User { login avatarUrl }
            ... on Team { name teamAvatarUrl: avatarUrl }
          }
        }
      }
      latestReviews(first: ${PEOPLE_SHOWN}) { nodes { state author { login avatarUrl } } }
      commitCount: commits { totalCount }
      baseRefName headRefName headRefOid additions deletions changedFiles
      files(first: ${FILES_SHOWN}) { nodes { path changeType additions deletions } }
      commits(last: 1) {
        nodes {
          commit {
            status { contexts { context state targetUrl description } }
            statusCheckRollup {
              contexts {
                checkRunCountsByState { state count }
                statusContextCountsByState { state count }
              }
            }
          }
        }
      }
    }
  }
}`

export type Person = Maybe<Pick<Actor, 'login'> & { avatarUrl: string }>

type RequestedReviewer = Maybe<
  | (Required<Pick<User, '__typename' | 'login'>> & { avatarUrl: string })
  | (Required<Pick<Team, '__typename' | 'name'>> & {
      teamAvatarUrl: string | null
    })
  | Required<Pick<Bot | Mannequin, '__typename'>>
>

export type DetailsNode = Pick<
  PullRequest,
  | 'number'
  | 'title'
  | 'body'
  | 'state'
  | 'isDraft'
  | 'baseRefName'
  | 'headRefName'
  | 'additions'
  | 'deletions'
  | 'changedFiles'
  | 'mergeStateStatus'
> & {
  mergeQueueEntry: Maybe<
    Pick<MergeQueueEntry, 'position' | 'state'> & { enqueuedAt: string }
  >
  url: string
  updatedAt: string
  comments: Pick<IssueCommentConnection, 'totalCount'>
  assignees: { nodes: NonNullable<Person>[] }
  labels: Maybe<{ nodes: Pick<Label, 'name' | 'color'>[] }>
  reviewRequests: Maybe<{
    nodes: Maybe<{ requestedReviewer: RequestedReviewer }>[] | null
  }>
  latestReviews: Maybe<{
    nodes: Maybe<{ state: GithubReviewState; author: Person }>[] | null
  }>
  commitCount: Pick<PullRequestCommitConnection, 'totalCount'>
  mergedAt: Maybe<string>
  closedAt: Maybe<string>
  headRefOid: string
  mergedBy: Person
  mergeCommit: Maybe<{ oid: string }>
  author: Person
  files: Maybe<{
    nodes: Pick<
      PullRequestChangedFile,
      'path' | 'changeType' | 'additions' | 'deletions'
    >[]
  }>
  commits: {
    nodes: {
      commit: {
        status: Maybe<{
          contexts: (Pick<
            StatusContext,
            'context' | 'state' | 'description'
          > & {
            targetUrl: Maybe<string>
          })[]
        }>
        statusCheckRollup: Maybe<CheckRollup>
      }
    }[]
  }
}

export type CheckRollup = {
  contexts: {
    checkRunCountsByState: Maybe<Pick<CheckRunStateCount, 'state' | 'count'>[]>
    statusContextCountsByState: Maybe<
      Pick<StatusContextStateCount, 'state' | 'count'>[]
    >
  }
}

export type DetailsData = {
  repository: Maybe<{ pullRequest: Maybe<DetailsNode> }>
}
