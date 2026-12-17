import type { WorkerView } from '@workcell/core'
import {
  checkCountLineOf,
  checksSummaryOf,
  PULL_REQUEST_STATES,
  pullRequestStateKeyOf
} from '#/constants/pull-request-status.ts'
import { statusOfWorker } from '#/constants/worker-status.ts'
import { formatUsd } from '#/lib/money.ts'
import type { IntegrationMarks } from '#/server/console-context.ts'
import type { ConsoleContext } from './console-context.ts'
import { integrationMarksOf } from './integration-marks.ts'
import { readPullRequest, type PullRequestRead } from './pull-request-read.ts'
import { readTicket, type TicketRead } from './ticket-read.ts'
import { withLinks, type WorkerWithLinks } from './worker-links.ts'

export type WorkerPanel = {
  worker: WorkerWithLinks
  ticket?: TicketRead | null
  pullRequest?: PullRequestRead | null
  marks: IntegrationMarks
}

export class UnknownWorkerError extends Error {
  constructor(name: string, known: readonly string[]) {
    super(
      known.length === 0
        ? `No worker is named ${name}. The host shows no worker now.`
        : `No worker is named ${name}. The workers it can show: ${known.join(', ')}.`
    )
    this.name = 'UnknownWorkerError'
  }
}

const liveThenLatest = (left: WorkerView, right: WorkerView) => {
  if ((left.outcome === undefined) !== (right.outcome === undefined)) {
    return left.outcome === undefined ? -1 : 1
  }

  return right.startedAt - left.startedAt
}

const workerOf = async (context: ConsoleContext, nameOrThread: string) => {
  const board = await context.workers.board()
  const workers = await board.toArrayWhenReady()
  const [named] = workers
    .filter(({ name }) => {
      return name === nameOrThread
    })
    .toSorted(liveThenLatest)
  const shown =
    workers.find(({ threadId }) => {
      return threadId === nameOrThread
    }) ?? named

  if (shown === undefined) {
    throw new UnknownWorkerError(
      nameOrThread,
      [
        ...new Set(
          workers.map((worker) => {
            return worker.name
          })
        )
      ].toSorted((left, right) => {
        return left.localeCompare(right)
      })
    )
  }

  return shown
}

export const readWorkerPanel = async (
  context: ConsoleContext,
  nameOrThread: string
): Promise<WorkerPanel> => {
  const worker = await workerOf(context, nameOrThread)
  const [withItsLinks, ticket, pullRequest] = await Promise.all([
    withLinks(context, worker),
    worker.subject === undefined
      ? undefined
      : readTicket(context, worker.subject),
    worker.pullRequest === undefined
      ? undefined
      : readPullRequest(context, worker.pullRequest, worker.pullRequestRevision)
  ])

  return {
    worker: withItsLinks,
    ticket,
    pullRequest,
    marks: integrationMarksOf(context)
  }
}

export const spendLineOf = ({ spentUsd, budgetUsd }: WorkerView) => {
  return budgetUsd === undefined
    ? `It spent ${formatUsd(spentUsd)}.`
    : `It spent ${formatUsd(spentUsd)} of its ${formatUsd(budgetUsd)} budget.`
}

const placeLineOf = ({ repository, branch }: WorkerView) => {
  return branch === undefined
    ? `It works in ${repository}.`
    : `It works in ${repository}, on the branch ${branch}.`
}

const ticketLinesOf = ({ worker, ticket }: WorkerPanel) => {
  if (ticket === undefined) {
    return ['It carries no ticket: it started from a message.']
  }

  if (ticket === null) {
    return [`No tracker is plugged into this host to read ${worker.subject}.`]
  }

  if ('failure' in ticket) {
    return [`${ticket.tracker} gave no ticket: ${ticket.failure}`]
  }

  if (ticket.ticket === null) {
    return [`${ticket.tracker} has no ticket ${worker.subject}.`]
  }

  const { key, state, title, url } = ticket.ticket

  return [`Ticket ${key} (${state.name}): ${title}. ${url}`]
}

const pullRequestLinesOf = ({ worker, pullRequest }: WorkerPanel) => {
  if (pullRequest === undefined) {
    return ['No pull request yet.']
  }

  if (pullRequest === null) {
    return [`Its pull request: ${worker.pullRequest}`]
  }

  if ('failure' in pullRequest) {
    return [`The pull request did not load: ${pullRequest.failure}`]
  }

  if (pullRequest.pullRequest === null) {
    return [`The pull request ${worker.pullRequest} is no longer there.`]
  }

  const { key, title, url, checks, checkCounts } = pullRequest.pullRequest
  const state =
    PULL_REQUEST_STATES[pullRequestStateKeyOf(pullRequest.pullRequest)]
  const { label } = checksSummaryOf(checkCounts)
  const counts = checkCountLineOf(checkCounts)
  const failing = checks.flatMap(({ name, state: checkState }) => {
    return checkState === 'failure' ? [name] : []
  })

  return [
    `Pull request ${key} (${state.label}): ${title}. ${url}`,
    counts === '' ? `${label}.` : `${label}: ${counts}.`,
    ...(failing.length === 0 ? [] : [`Failing: ${failing.join(', ')}.`])
  ]
}

export const workerPanelText = (panel: WorkerPanel) => {
  const { worker } = panel
  const status = statusOfWorker(worker)

  return [
    `${worker.name}: ${status.label}. ${status.hint}`,
    spendLineOf(worker),
    placeLineOf(worker),
    ...ticketLinesOf(panel),
    ...pullRequestLinesOf(panel)
  ].join('\n')
}
