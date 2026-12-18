import type { WatchedPullRequest } from '#/api/watch-query.ts'
import { reviewThreadSteer } from '#/prompts/github.ts'
import { personCommentOf } from './person-interventions.ts'
import { END_TURN, wake, type EventOf } from './pull-request-event.ts'
import {
  isAnAsk,
  isAPerson,
  isBot,
  isOwnOrGhost
} from './pull-request-people.ts'

export function commentEvents(
  { reviewThreads, comments, reviews, url }: WatchedPullRequest,
  viewerLogin: string,
  eventOf: EventOf
) {
  const threadEvents = reviewThreads.nodes
    .filter(({ isResolved }) => {
      return !isResolved
    })
    .flatMap(({ comments: threadComments }) => {
      return threadComments.nodes
    })
    .filter(({ author }) => {
      return !isOwnOrGhost(author, viewerLogin)
    })
    .map((comment) => {
      const { id, url: commentUrl, author } = comment

      return eventOf({
        kind: 'review-comment',
        id,
        action: wake(
          'steer',
          `${author?.login} commented on a review thread of the pull request ${url}: ${commentUrl}. ${reviewThreadSteer(END_TURN)}`,
          personCommentOf(comment, viewerLogin)
        )
      })
    })
  const conversationEvents = comments.nodes
    .filter(({ author }) => {
      return !isOwnOrGhost(author, viewerLogin) && !isBot(author)
    })
    .map((comment) => {
      const { id, url: commentUrl, author } = comment

      return eventOf({
        kind: 'comment',
        id,
        action: wake(
          'steer',
          `${author?.login} commented on the pull request ${url}: ${commentUrl}. Read the comment, then push a fix, or reply on the pull request. ${END_TURN}`,
          personCommentOf(comment, viewerLogin)
        )
      })
    })
  const reviewEvents = reviews.nodes
    .filter((review) => {
      return isAPerson(review.author, viewerLogin) && isAnAsk(review)
    })
    .map((review) => {
      const { id, url: reviewUrl, author, state } = review
      const verdict =
        state === 'CHANGES_REQUESTED' ? ' and asked for changes' : ''

      return eventOf({
        kind: 'review',
        id,
        action: wake(
          'steer',
          `${author?.login} reviewed the pull request ${url}${verdict}: ${reviewUrl}. Read the review, then push a fix, or reply on the pull request. ${END_TURN}`,
          personCommentOf(review, viewerLogin)
        )
      })
    })

  return [...threadEvents, ...conversationEvents, ...reviewEvents]
}
