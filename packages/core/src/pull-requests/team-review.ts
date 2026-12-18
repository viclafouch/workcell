import type { PullRequestState } from './pull-request.ts'

export type TeamReviewState = 'not-needed' | 'awaited' | 'given'

export type TeamPullRequestFile = {
  path: string
  isOwned: boolean
  patch?: string
}

export type TeamPullRequest = {
  key: string
  title: string
  url: string
  description: string
  state: PullRequestState
  headCommit: string
  teamReview: TeamReviewState
  files: TeamPullRequestFile[]
  author?: string
}

export type ApprovedPullRequest = Pick<
  TeamPullRequest,
  'key' | 'url' | 'files'
> & { approver: string }

export type TeamApproval = Pick<TeamPullRequest, 'url' | 'headCommit'>

export type TeamReviews = {
  urlsIn: (text: string) => string[]
  read: (url: string) => Promise<TeamPullRequest | null>
  approvedLike: (pullRequest: TeamPullRequest) => Promise<ApprovedPullRequest[]>
  approve: (approval: TeamApproval) => Promise<void>
}

export type ReviewMessage = { author: string; text: string }
