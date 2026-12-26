import { setTimeout } from 'node:timers/promises'
import { z } from 'zod'
import { startLoop, type TakeEvent } from '@workcell/core'
import type { FailedJob } from '#/api/github-api.ts'
import { pullRequestRefOf } from '#/api/pull-request-ref.ts'
import type {
  PullRequestHead,
  PullRequestRead,
  WatchedPullRequest
} from '#/api/watch-query.ts'
import { GITHUB_EVENTS } from '#/webhooks/github-bridge.ts'
import { actionHandler } from './event-actions.ts'
import { mergeMetadataSchema } from './merge-metadata.ts'
import type { PullRequestEvent } from './pull-request-event.ts'
import { pullRequestEvents } from './pull-request-events.ts'
import { pullRequestReads } from './pull-request-reads.ts'
import { failedCheckRunCount } from './red-checks.ts'
import {
  isMergePending,
  matchIsOnABranch,
  redRoundsOf,
  type PullRequestWatcherParams,
  type WatchedWorker,
  type WorkerOnABranch
} from './watched-worker.ts'
import {
  recordBackgroundMerge,
  recordPullRequest,
  recordRevision
} from './worker-records.ts'

const changedRepositorySchema = z.object({ repository: z.string() })

type PollReads = {
  viewerLogin: string
  redHeadsRead: Map<string, readonly FailedJob[]>
}

export function createPullRequestWatcher({
  github,
  liveWorkers,
  updateWorker,
  wakeWorker,
  postLine,
  finishWorker,
  recordIntervention,
  pollIntervalMs,
  logger,
  lines,
  reviewGate,
  personChecks,
  maxRedRounds,
  mergeAfterAGo = []
}: PullRequestWatcherParams) {
  const pullRequestNumbers = new Map<string, number>()
  let sentInputIds = new Set<string>()
  let failedJobsByRedHead = new Map<string, readonly FailedJob[]>()

  const handle = actionHandler({
    github,
    wakeWorker,
    postLine:
      postLine ??
      (async ({ threadId, line }) => {
        logger.info({ threadId }, line)
      }),
    updateWorker,
    finishWorker,
    recordIntervention
  })

  const send = async (
    threadId: string,
    pullRequestUrl: string,
    event: PullRequestEvent
  ) => {
    const { kind, inputId, action } = event
    const details = { threadId, pullRequest: pullRequestUrl, kind, inputId }

    try {
      const isHandled = await handle(threadId, event)
      logger.info(
        { ...details, action: action.type },
        isHandled
          ? 'pull request event sent'
          : 'pull request event held: the worker runs a turn, the next poll sends it again'
      )

      return isHandled
    } catch (error) {
      logger.error(
        { ...details, error },
        'pull request event not sent: the next poll sends it again'
      )

      return false
    }
  }

  const failedJobsOf = async (
    { threadId, repository }: WatchedWorker,
    pullRequest: WatchedPullRequest,
    redHeadsRead: Map<string, readonly FailedJob[]>
  ) => {
    if (failedCheckRunCount(pullRequest) === 0) {
      return []
    }

    const { headRefOid, url, statusCheckRollup } = pullRequest
    const redHead = `${repository}:${headRefOid}:${JSON.stringify(statusCheckRollup?.contexts.checkRunCountsByState)}`

    try {
      const failedJobs =
        failedJobsByRedHead.get(redHead) ??
        (await github.readFailedJobs({ repository, headSha: headRefOid }))
      redHeadsRead.set(redHead, failedJobs)

      return failedJobs
    } catch (error) {
      logger.error(
        { threadId, pullRequest: url, error },
        'failed jobs not read: the next poll reads them again'
      )

      return []
    }
  }

  const recordRedRound = async (
    worker: WatchedWorker,
    { redRound }: PullRequestEvent
  ) => {
    const { threadId } = worker
    const redRounds = redRoundsOf(worker)

    if (redRound === undefined || redRounds.includes(redRound)) {
      return true
    }

    try {
      await updateWorker({
        threadId,
        metadata: { redRounds: [...redRounds, redRound] }
      })

      return true
    } catch (error) {
      logger.error(
        { threadId, redRound, error },
        'red round not recorded: the next poll records it again'
      )

      return false
    }
  }

  const headOf = ({
    threadId,
    repository,
    branch,
    pullRequest
  }: WorkerOnABranch): PullRequestHead => {
    return {
      repository,
      branch,
      number:
        pullRequestNumbers.get(threadId) ??
        pullRequestRefOf(pullRequest ?? '')?.number
    }
  }

  const takeRead = async (
    worker: WorkerOnABranch,
    read: Extract<PullRequestRead, { found: true }>,
    { viewerLogin, redHeadsRead }: PollReads
  ) => {
    pullRequestNumbers.set(worker.threadId, read.number)
    await recordPullRequest({
      updateWorker,
      logger,
      worker,
      pullRequest: read.url
    })
    const { pullRequest } = read

    if (pullRequest === undefined) {
      return []
    }

    await recordRevision({ updateWorker, logger, worker, pullRequest })

    const mergeMetadata = mergeMetadataSchema.safeParse(worker).data
    await recordBackgroundMerge({
      github,
      updateWorker,
      logger,
      worker,
      pullRequest,
      hostMerge: mergeMetadata?.hostMerge
    })
    const events = pullRequestEvents({
      repository: worker.repository,
      workerName: worker.name,
      hostMerge: mergeMetadata?.hostMerge,
      pullRequest,
      viewerLogin,
      subject: worker.subject,
      lines,
      reviewGate,
      failedJobs: await failedJobsOf(worker, pullRequest, redHeadsRead),
      personChecks,
      isAfterAGo: mergeAfterAGo.includes(worker.repository),
      mergeRefusal: mergeMetadata?.mergeRefusal,
      starterId: worker.starterId,
      redRounds:
        maxRedRounds === undefined
          ? undefined
          : {
              max: maxRedRounds,
              recorded: redRoundsOf(worker)
            }
    })

    const sent: string[] = []

    for (const event of events) {
      const isSent =
        sentInputIds.has(event.inputId) ||
        // oxlint-disable-next-line no-await-in-loop -- the events of a pull request reach the worker in order
        ((await recordRedRound(worker, event)) &&
          // oxlint-disable-next-line no-await-in-loop -- the red round is recorded before its event reaches the worker
          (await send(worker.threadId, pullRequest.url, event)))

      if (isSent) {
        sent.push(event.inputId)
      }
    }

    return sent
  }

  const readPullRequests = async () => {
    const workers = liveWorkers().filter(matchIsOnABranch)

    if (workers.length === 0) {
      return
    }

    const { viewerLogin, reads } = await github.readPullRequests(
      workers.map(headOf)
    )
    const sentAndStillVisible = new Set<string>()
    const poll = {
      viewerLogin,
      redHeadsRead: new Map<string, readonly FailedJob[]>()
    }

    for (const [index, read] of reads.entries()) {
      const worker = workers[index]

      if (worker !== undefined && read.found) {
        // oxlint-disable-next-line no-await-in-loop -- the pull requests reach their workers one after the other, inside the paced budget of the poll
        for (const inputId of await takeRead(worker, read, poll)) {
          sentAndStillVisible.add(inputId)
        }
      }
    }

    for (const threadId of pullRequestNumbers.keys()) {
      if (
        !workers.some((worker) => {
          return worker.threadId === threadId
        })
      ) {
        pullRequestNumbers.delete(threadId)
      }
    }

    sentInputIds = sentAndStillVisible
    failedJobsByRedHead = poll.redHeadsRead
  }

  const reads = pullRequestReads({
    read: readPullRequests,
    hasPendingMerge: () => {
      return liveWorkers().some(isMergePending)
    },
    logger
  })

  const takeChange: TakeEvent = async ({ data }) => {
    const { repository } = changedRepositorySchema.parse(data)
    const isWatched = liveWorkers().some((worker) => {
      return worker.repository === repository && matchIsOnABranch(worker)
    })

    if (isWatched) {
      await reads.readOnEvent()
    }
  }

  const run = async (signal: AbortSignal) => {
    if (pollIntervalMs === undefined) {
      await reads.watch(signal)

      return
    }

    while (!signal.aborted) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- the poll reads once per interval
        await reads.readInTurn()
      } catch (error) {
        logger.error({ error }, 'pull request poll failed')
      }

      // oxlint-disable-next-line no-await-in-loop -- the poll waits between two reads
      await setTimeout(pollIntervalMs, null, { signal }).catch(() => {
        return null
      })
    }
  }

  return {
    pollOnce: reads.readInTurn,
    triggers: { [GITHUB_EVENTS.pullRequestChanged]: takeChange },
    start: () => {
      return startLoop(run)
    }
  }
}
