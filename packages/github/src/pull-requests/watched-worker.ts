import { z } from 'zod'
import type {
  RecordInterventionParams,
  ThreadLine,
  UpdateWorkerParams,
  WakeWorkerParams,
  WorkerFinish
} from '@workcell/core'
import type { GithubApi } from '#/api/github-api.ts'
import type { PullRequestLines } from '#/prompts/github.ts'
import { mergeMetadataSchema } from './merge-metadata.ts'
import type { ReviewGate } from './red-checks.ts'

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

export type PullRequestWatcherParams = {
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

export type WorkerOnABranch = WatchedWorker & { branch: string }

const redRoundsSchema = z.array(z.string())

export function redRoundsOf({ redRounds }: WatchedWorker) {
  return redRoundsSchema.safeParse(redRounds).data ?? []
}

const PULL_REQUEST_PATH = /\/pull\/(?<number>\d+)$/u

export function recordedNumberOf(pullRequest: string | undefined) {
  const number = pullRequest?.match(PULL_REQUEST_PATH)?.groups?.number

  return number === undefined ? undefined : Number(number)
}

export function isMergePending(worker: WatchedWorker) {
  return (
    mergeMetadataSchema.safeParse(worker).data?.hostMerge?.uuid !== undefined
  )
}

export function matchIsOnABranch(
  worker: WatchedWorker
): worker is WorkerOnABranch {
  return worker.branch !== undefined
}
