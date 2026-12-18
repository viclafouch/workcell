import type { CheckRunState, StatusState } from '@octokit/graphql-schema'
import type { FailedJob } from '#/api/github-api.ts'
import type { StatusContext, WatchedPullRequest } from '#/api/watch-query.ts'
import type { PullRequestLines } from '#/prompts/github.ts'
import {
  END_TURN,
  isOneOf,
  post,
  wake,
  type EventOf,
  type PullRequestEvent
} from './pull-request-event.ts'
import { hasRunningChecks, statusesOf } from './running-checks.ts'

export const RED_STATES = new Set<StatusState>(['FAILURE', 'ERROR'])

const FAILED_CHECK_RUN_STATES = new Set<CheckRunState>(['FAILURE', 'TIMED_OUT'])

const SHORT_SHA_LENGTH = 7

export type ReviewGate = {
  context: string
  waitingDescriptions: readonly string[]
}

export type RedCheck = {
  kind: 'status' | 'job'
  name: string
  url: string | null
}

export type RedRounds = {
  max: number
  recorded: readonly string[]
}

type RedCheckParams = {
  redChecks: readonly RedCheck[]
  personChecks: readonly string[]
  lines: PullRequestLines
  redRounds: RedRounds | undefined
  reviewGate: ReviewGate | undefined
}

export function failedCheckRunCount({ statusCheckRollup }: WatchedPullRequest) {
  if (!isOneOf(RED_STATES, statusCheckRollup?.state)) {
    return 0
  }

  return (statusCheckRollup?.contexts.checkRunCountsByState ?? [])
    .filter(({ state }) => {
      return FAILED_CHECK_RUN_STATES.has(state)
    })
    .reduce((total, { count }) => {
      return total + count
    }, 0)
}

function redCheckSummary(headRefOid: string, checks: readonly RedCheck[]) {
  const count = checks.length === 1 ? '1 check' : `${checks.length} checks`

  return `${count} failed on ${headRefOid.slice(0, SHORT_SHA_LENGTH)}.`
}

function redStatuses(
  statuses: readonly StatusContext[],
  reviewGate: ReviewGate | undefined
): RedCheck[] {
  return statuses
    .filter(({ context, state }) => {
      return RED_STATES.has(state) && context !== reviewGate?.context
    })
    .map(({ context, targetUrl }) => {
      return { kind: 'status', name: context, url: targetUrl }
    })
}

function redCheckText({ kind, name, url }: RedCheck) {
  return ` The ${kind} "${name}" failed: ${url ?? 'no link'}.`
}

function roundOf(roundKey: string, { recorded }: RedRounds) {
  const index = recorded.indexOf(roundKey)

  return (index === -1 ? recorded.length : index) + 1
}

type RedRoundEventParams = {
  pullRequest: WatchedPullRequest
  roundKey: string
  redRounds: RedRounds | undefined
  lines: PullRequestLines
  wakeEvent: () => PullRequestEvent
  eventOf: EventOf
}

function redRoundEvent({
  pullRequest: { url },
  roundKey,
  redRounds,
  lines,
  wakeEvent,
  eventOf
}: RedRoundEventParams) {
  if (redRounds === undefined) {
    return wakeEvent()
  }

  const round = roundOf(roundKey, redRounds)

  return round > redRounds.max
    ? eventOf({
        kind: 'red-round-cap',
        id: roundKey,
        action: post(lines.redRoundCap({ pullRequestUrl: url, rounds: round })),
        redRound: roundKey
      })
    : { ...wakeEvent(), redRound: roundKey }
}

export function currentRedChecks(
  pullRequest: WatchedPullRequest,
  reviewGate: ReviewGate | undefined,
  failedJobs: readonly FailedJob[]
): RedCheck[] {
  if (!isOneOf(RED_STATES, pullRequest.statusCheckRollup?.state)) {
    return []
  }

  return [
    ...redStatuses(statusesOf(pullRequest), reviewGate),
    ...failedJobs.map(({ name, url: jobUrl }): RedCheck => {
      return { kind: 'job', name, url: jobUrl }
    })
  ]
}

export function redCheckEvents(
  pullRequest: WatchedPullRequest,
  { redChecks, personChecks, lines, redRounds, reviewGate }: RedCheckParams,
  eventOf: EventOf
) {
  const { headRefOid, url } = pullRequest

  const clearedByAPerson = ({ name }: RedCheck) => {
    return personChecks.includes(name)
  }
  const workerChecks = redChecks.filter((check) => {
    return !clearedByAPerson(check)
  })
  const roundKey = `${headRefOid}:${workerChecks
    .map(({ name, url: checkUrl }) => {
      return checkUrl ?? name
    })
    .toSorted()
    .join(',')}`
  const wakeEvent = () => {
    return eventOf({
      kind: 'red-check',
      id: roundKey,
      action: wake(
        'steer',
        `${redCheckSummary(headRefOid, workerChecks)}\n\nThe pull request watcher sends this, not a person. The checks of the pull request ${url} failed on ${headRefOid}, and none of them still runs.${workerChecks.map(redCheckText).join('')} Read the log of a failed job with \`gh run view --job JOB_ID --log-failed\`, where JOB_ID ends its link. Push a fix, or ask with the question tool when you cannot fix it. ${END_TURN}`
      )
    })
  }
  const wakeEvents =
    workerChecks.length === 0 || hasRunningChecks(pullRequest, reviewGate)
      ? []
      : [
          redRoundEvent({
            pullRequest,
            roundKey,
            redRounds,
            lines,
            wakeEvent,
            eventOf
          })
        ]
  const personEvents = redChecks
    .filter(clearedByAPerson)
    .map(({ name, url: checkUrl }) => {
      return eventOf({
        kind: 'person-check',
        id: `${headRefOid}:${name}`,
        action: post(
          lines.personCheck({ pullRequestUrl: url, check: name, checkUrl })
        )
      })
    })

  return [...wakeEvents, ...personEvents]
}
