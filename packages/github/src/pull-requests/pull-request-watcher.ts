import { setTimeout } from 'node:timers/promises'
import { z } from 'zod'
import {
  startLoop,
  type RecordInterventionParams,
  type TakeEvent,
  type ThreadLine,
  type UpdateWorkerParams,
  type WakeWorkerParams,
  type WorkerFinish
} from '@workcell/core'
import type {
  AsyncMerge,
  FailedJob,
  GithubApi,
  PullRequestHead,
  PullRequestRead,
  WatchedPullRequest
} from '#/api/github-api.ts'
import type { PullRequestLines } from '#/prompts/github.ts'
import { GITHUB_EVENTS } from '#/webhooks/github-bridge.ts'
import { mergeMetadataSchema, type HostMerge } from './merge-metadata.ts'
import {
  failedCheckRunCount,
  pullRequestEvents,
  type PullRequestEvent,
  type ReviewGate
} from './pull-request-events.ts'
import { pullRequestReads } from './pull-request-reads.ts'
import { revisionOf } from './pull-request-revision.ts'

type LogLine = (details: Record<string, unknown>, message: string) => void

export type WatchedWorker = {
  threadId: string
  name?: string
  repository: string
  subject?: string
  branch?: string
  pullRequest?: string
  pullRequestRevision?: unknown
  redRounds?: unknown
  hostMerge?: unknown
  mergeRefusal?: unknown
  starterId?: string
}

type PullRequestWatcherParams = {
  github: GithubApi
  liveWorkers: () => readonly WatchedWorker[]
  updateWorker: (update: UpdateWorkerParams) => Promise<void>
  wakeWorker: (wake: WakeWorkerParams) => Promise<void>
  finishWorker: (finish: WorkerFinish) => Promise<boolean>
  recordIntervention: (params: RecordInterventionParams) => Promise<void>
  logger: { info: LogLine; error: LogLine }
  pollIntervalMs?: number
  lines?: PullRequestLines
  reviewGate?: ReviewGate
  personChecks?: readonly string[]
  maxRedRounds?: number
  mergeAfterAGo?: readonly string[]
  postLine?: (line: ThreadLine) => Promise<void>
}

type WorkerOnABranch = WatchedWorker & { branch: string }

const changedRepositorySchema = z.object({ repository: z.string() })

const redRoundsSchema = z.array(z.string())

function redRoundsOf({ redRounds }: WatchedWorker) {
  return redRoundsSchema.safeParse(redRounds).data ?? []
}

const PULL_REQUEST_PATH = /\/pull\/(?<number>\d+)$/u

function recordedNumberOf(pullRequest: string | undefined) {
  const number = pullRequest?.match(PULL_REQUEST_PATH)?.groups?.number

  return number === undefined ? undefined : Number(number)
}

function isMergePending(worker: WatchedWorker) {
  return (
    mergeMetadataSchema.safeParse(worker).data?.hostMerge?.uuid !== undefined
  )
}

function matchIsOnABranch(worker: WatchedWorker): worker is WorkerOnABranch {
  return worker.branch !== undefined
}

type RecordPullRequestParams = Pick<
  PullRequestWatcherParams,
  'updateWorker' | 'logger'
> & {
  worker: WatchedWorker
  pullRequest: string
}

async function recordPullRequest({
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

async function recordRevision({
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

async function recordMerge({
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

async function recordBackgroundMerge({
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

type ActionHandlerParams = Pick<
  PullRequestWatcherParams,
  | 'github'
  | 'wakeWorker'
  | 'updateWorker'
  | 'finishWorker'
  | 'recordIntervention'
> &
  Required<Pick<PullRequestWatcherParams, 'postLine'>>

function actionHandler({
  github,
  wakeWorker,
  postLine,
  updateWorker,
  finishWorker,
  recordIntervention
}: ActionHandlerParams) {
  return async (threadId: string, { inputId, action }: PullRequestEvent) => {
    switch (action.type) {
      case 'wake': {
        const { delivery, message, intervention } = action

        if (intervention !== undefined) {
          await recordIntervention({ threadId, intervention })
        }

        await wakeWorker({ threadId, inputId, message, delivery })

        return true
      }
      case 'post': {
        await postLine({ threadId, inputId, line: action.line })

        return true
      }
      case 'merge': {
        const { request } = action
        await updateWorker({
          threadId,
          metadata: { hostMerge: { head: request.sha } }
        })
        await recordMerge({
          updateWorker,
          threadId,
          head: request.sha,
          merge: await github.requestMerge(request)
        })

        return true
      }
      case 'intervene': {
        await recordIntervention({
          threadId,
          intervention: action.intervention
        })

        return true
      }
      case 'finish': {
        const { report, outcome, intervention } = action

        return finishWorker(
          intervention === undefined
            ? { threadId, report, outcome }
            : { threadId, report, outcome, intervention }
        )
      }
    }
  }
}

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
      number: pullRequestNumbers.get(threadId) ?? recordedNumberOf(pullRequest)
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
