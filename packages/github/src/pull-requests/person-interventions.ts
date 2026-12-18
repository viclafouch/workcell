import type { NewIntervention } from '@workcell/core'
import type { Author, WatchedPullRequest } from '#/api/watch-query.ts'
import type { HostMerge } from './merge-metadata.ts'
import type { EventOf } from './pull-request-event.ts'
import { isAPerson } from './pull-request-people.ts'
import { isMergedByHand, isWorkerCommit } from './until-a-github-app.ts'

type HandMergeParams = {
  pullRequest: WatchedPullRequest
  mergeId: string
  hostMerge: HostMerge
}

type PersonComment = {
  id: string
  url: string
  createdAt: string
  author: Author
}

function personOf(
  user: { login: string; avatarUrl?: string } | null | undefined
) {
  return user === null || user === undefined
    ? undefined
    : {
        name: user.login,
        ...(user.avatarUrl === undefined ? {} : { avatarUrl: user.avatarUrl })
      }
}

function timeOf(isoDate: string) {
  return Temporal.Instant.from(isoDate).epochMilliseconds
}

export function personCommitEvents(
  { history }: WatchedPullRequest,
  workerName: string | undefined,
  eventOf: EventOf
) {
  if (workerName === undefined) {
    return []
  }

  return history.nodes
    .filter(({ commit }) => {
      return !isWorkerCommit(commit, workerName)
    })
    .map(({ commit: { oid, url, messageHeadline, committedDate, author } }) => {
      return eventOf({
        kind: 'person-commit',
        id: oid,
        action: {
          type: 'intervene',
          intervention: {
            id: `commit:${oid}`,
            kind: 'commit',
            by: author?.user?.login ?? author?.name ?? undefined,
            person: personOf(author?.user),
            at: timeOf(committedDate),
            cause: `${messageHeadline}: ${url}`
          }
        }
      })
    })
}

export function handMergeOf({
  pullRequest: { url, mergedBy, mergedAt, headRefOid },
  mergeId,
  hostMerge
}: HandMergeParams): NewIntervention | undefined {
  return isMergedByHand(hostMerge, headRefOid)
    ? {
        id: `merge:${mergeId}`,
        kind: 'merge',
        by: mergedBy?.login,
        person: personOf(mergedBy),
        at: mergedAt === null ? undefined : timeOf(mergedAt),
        cause: url
      }
    : undefined
}

export function personCommentOf(
  { id, url, createdAt, author }: PersonComment,
  viewerLogin: string
): NewIntervention | undefined {
  return isAPerson(author, viewerLogin)
    ? {
        id: `comment:${id}`,
        kind: 'message',
        by: author?.login,
        person: personOf(author),
        at: timeOf(createdAt),
        cause: url
      }
    : undefined
}
