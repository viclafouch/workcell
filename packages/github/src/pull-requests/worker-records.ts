import type { AsyncMerge } from '#/api/merge-api.ts'
import type { WatchedPullRequest } from '#/api/watch-query.ts'
import type { HostMerge } from './merge-metadata.ts'
import { revisionOf } from './pull-request-revision.ts'
import type {
  PullRequestWatcherParams,
  WatchedWorker
} from './watched-worker.ts'

type RecordPullRequestParams = Pick<
  PullRequestWatcherParams,
  'updateWorker' | 'logger'
> & {
  worker: WatchedWorker
  pullRequest: string
}

export async function recordPullRequest({
  updateWorker,
  logger,
  worker: { threadId, pullRequest: recorded },
  pullRequest
}: RecordPullRequestParams) {
  if (recorded === pullRequest) {
    return
  }

  try {
    await updateWorker({ threadId, metadata: { pullRequest } })
    logger.info({ threadId, pullRequest }, 'pull request recorded')
  } catch (error) {
    logger.error(
      { threadId, pullRequest, error },
      'pull request not recorded: the next poll records it again'
    )
  }
}

type RecordRevisionParams = Pick<
  PullRequestWatcherParams,
  'updateWorker' | 'logger'
> & {
  worker: WatchedWorker
  pullRequest: WatchedPullRequest
}

export async function recordRevision({
  updateWorker,
  logger,
  worker: { threadId, pullRequestRevision: recorded },
  pullRequest
}: RecordRevisionParams) {
  const pullRequestRevision = revisionOf(pullRequest)

  if (recorded === pullRequestRevision) {
    return
  }

  try {
    await updateWorker({ threadId, metadata: { pullRequestRevision } })
  } catch (error) {
    logger.error(
      { threadId, pullRequest: pullRequest.url, error },
      'pull request revision not recorded: the next poll records it again'
    )
  }
}

type RecordMergeParams = Pick<PullRequestWatcherParams, 'updateWorker'> & {
  threadId: string
  head: string
  merge: AsyncMerge
}

export async function recordMerge({
  updateWorker,
  threadId,
  head,
  merge
}: RecordMergeParams) {
  switch (merge.status) {
    case 'pending': {
      await updateWorker({
        threadId,
        metadata: { hostMerge: { head, uuid: merge.uuid } }
      })

      return
    }
    case 'done': {
      await updateWorker({ threadId, metadata: { hostMerge: { head } } })

      return
    }
    case 'refused': {
      await updateWorker({ threadId, metadata: { mergeRefusal: merge.cause } })
    }
  }
}

type RecordBackgroundMergeParams = Pick<
  PullRequestWatcherParams,
  'github' | 'updateWorker' | 'logger'
> & {
  worker: WatchedWorker
  pullRequest: WatchedPullRequest
  hostMerge: HostMerge
}

export async function recordBackgroundMerge({
  github,
  updateWorker,
  logger,
  worker: { threadId, repository },
  pullRequest: { number, headRefOid, merged, closed, isInMergeQueue },
  hostMerge
}: RecordBackgroundMergeParams) {
  const uuid = hostMerge?.uuid

  if (
    uuid === undefined ||
    hostMerge?.head !== headRefOid ||
    merged ||
    closed ||
    isInMergeQueue
  ) {
    return
  }

  try {
    const merge = await github.readMerge({ repository, number, uuid })

    if (merge !== undefined && merge.status !== 'pending') {
      await recordMerge({ updateWorker, threadId, head: headRefOid, merge })
    }
  } catch (error) {
    logger.error(
      { threadId, uuid, error },
      'merge result not read: the next poll reads it again'
    )
  }
}
