import type { PullRequestReviewState } from '@octokit/graphql-schema'
import type { TaskEnd } from '@workcell/core'
import type { Author, WatchedPullRequest } from '#/api/watch-query.ts'

const REVIEW_STATES_THAT_WAKE = new Set<PullRequestReviewState>([
  'CHANGES_REQUESTED',
  'COMMENTED'
])

type IsAnAskParams = Pick<
  WatchedPullRequest['reviews']['nodes'][number],
  'state' | 'body'
>

export function isBot(author: Author) {
  return author?.__typename === 'Bot'
}

export function isOwnOrGhost(author: Author, viewerLogin: string) {
  return author === null || author.login === viewerLogin
}

export function isAPerson(author: Author, viewerLogin: string) {
  return !isOwnOrGhost(author, viewerLogin) && !isBot(author)
}

export function isAnAsk({ state, body }: IsAnAskParams) {
  return (
    REVIEW_STATES_THAT_WAKE.has(state) &&
    (state === 'CHANGES_REQUESTED' || body.trim() !== '')
  )
}

export function mergeOutcome(
  { commits, reviewThreads, comments, reviews, mergedAt }: WatchedPullRequest,
  viewerLogin: string
): TaskEnd {
  const lastCommit = commits.nodes.at(-1)?.commit.committedDate
  const endedAt =
    mergedAt === null
      ? {}
      : { endedAt: Temporal.Instant.from(mergedAt).epochMilliseconds }

  if (lastCommit === undefined) {
    return { value: 'success', ...endedAt }
  }

  const lastCommitAt = Temporal.Instant.from(lastCommit)
  const asks = [
    ...reviewThreads.nodes.flatMap(({ comments: threadComments }) => {
      return threadComments.nodes
    }),
    ...comments.nodes,
    ...reviews.nodes.filter(isAnAsk)
  ]
  const isFixedAfterAnAsk = asks.some(({ author, createdAt }) => {
    return (
      isAPerson(author, viewerLogin) &&
      Temporal.Instant.compare(Temporal.Instant.from(createdAt), lastCommitAt) <
        0
    )
  })

  return { value: isFixedAfterAnAsk ? 'flawed' : 'success', ...endedAt }
}
