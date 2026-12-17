import {
  createCollection,
  localOnlyCollectionOptions,
  queryOnce
} from '@tanstack/react-db'
import {
  ticketsInLine,
  type PullRequestDetails,
  type QueuedTicket,
  type TicketDetails,
  type WorkerView
} from '@workcell/core'
import { DONE_TASKS_SHOWN, QUEUE_TICKETS_SHOWN } from '#/constants/board.ts'
import {
  PULL_REQUEST_STATES,
  pullRequestVerdictOf
} from '#/constants/pull-request-status.ts'
import { statusOfWorker } from '#/constants/worker-status.ts'
import {
  doneThreadIdsQuery,
  doneTotalsQuery,
  workersInProgressQuery
} from '#/lib/board-queries.ts'
import { countOf } from '#/lib/count-words.ts'
import { formatUsd } from '#/lib/money.ts'
import { pullRequestOfRead, ticketOfRead } from '#/lib/reads.ts'
import { nowLineOf } from '#/lib/worker-now.ts'
import type { IntegrationMarks } from '#/server/console-context.ts'
import type {
  ChatMark,
  ConsoleContext,
  WorkerIdentity
} from './console-context.ts'
import { integrationMarksOf } from './integration-marks.ts'
import { readPullRequest } from './pull-request-read.ts'
import { readTicket } from './ticket-read.ts'
import { withLinks, type WorkerWithLinks } from './worker-links.ts'
import { spendLineOf } from './worker-panel.ts'

export type BoardCardFacts = {
  worker: WorkerWithLinks
  ticket: TicketDetails | null
  pullRequest: PullRequestDetails | null
}

export type QueueRead =
  | { tracker: string; tickets: QueuedTicket[] }
  | { tracker: string; failure: string }

export type Board = {
  capacity: number
  finishedDays: number
  inProgress: BoardCardFacts[]
  queue: QueueRead | null
  done: BoardCardFacts[]
  doneTotals: { count: number; spentUsd: number }
  marks: IntegrationMarks
  chatMarks: ChatMark[]
  workerIdentities: readonly WorkerIdentity[]
}

const knownTicketOf = (
  { tracker }: ConsoleContext,
  { subject }: WorkerView
): TicketDetails | null => {
  return subject === undefined
    ? null
    : (tracker?.tickets.rows.get(subject) ?? null)
}

const ticketOf = async (
  context: ConsoleContext,
  worker: WorkerView
): Promise<TicketDetails | null> => {
  const { subject } = worker
  const known = knownTicketOf(context, worker)

  if (subject === undefined || known !== null) {
    return known
  }

  return ticketOfRead(await readTicket(context, subject))
}

const pullRequestOf = async (
  context: ConsoleContext,
  { pullRequest, pullRequestRevision }: WorkerView
) => {
  if (pullRequest === undefined) {
    return null
  }

  return pullRequestOfRead(
    await readPullRequest(context, pullRequest, pullRequestRevision)
  )
}

const queueOf = ({ tracker }: ConsoleContext): QueueRead | null => {
  if (tracker === undefined) {
    return null
  }

  const tickets = ticketsInLine(tracker.queue)
  const failure = tracker.queue.failure.get()

  return failure !== null && tickets.length === 0
    ? { tracker: tracker.name, failure }
    : { tracker: tracker.name, tickets }
}

export const readBoard = async (context: ConsoleContext): Promise<Board> => {
  const board = await context.workers.board()
  const workers = createCollection(
    localOnlyCollectionOptions({
      getKey: ({ threadId }: WorkerView) => {
        return threadId
      },
      initialData: await board.toArrayWhenReady()
    })
  )
  const [inProgress, done, doneTotals] = await Promise.all([
    queryOnce(workersInProgressQuery(workers)),
    queryOnce(doneThreadIdsQuery(workers)),
    queryOnce(doneTotalsQuery(workers))
  ])
  const knownChatThreadUrls = new Map<string, Promise<string | null>>()
  const factsOf = async (
    { threadId }: Pick<WorkerView, 'threadId'>,
    reads: { ticket: boolean; pullRequest: boolean }
  ): Promise<BoardCardFacts[]> => {
    const worker = workers.get(threadId)

    if (worker === undefined) {
      return []
    }

    const [withItsLinks, ticket, pullRequest] = await Promise.all([
      withLinks(context, worker, knownChatThreadUrls),
      reads.ticket ? ticketOf(context, worker) : knownTicketOf(context, worker),
      reads.pullRequest ? pullRequestOf(context, worker) : null
    ])

    return [{ worker: withItsLinks, ticket, pullRequest }]
  }

  const [progressFacts, doneFacts] = await Promise.all([
    Promise.all(
      inProgress.map((worker) => {
        return factsOf(worker, { ticket: true, pullRequest: true })
      })
    ),
    Promise.all(
      done.map((worker, place) => {
        return factsOf(worker, {
          ticket: place < DONE_TASKS_SHOWN,
          pullRequest: false
        })
      })
    )
  ])

  return {
    capacity: context.workers.capacity,
    finishedDays: context.workers.finishedDays,
    inProgress: progressFacts.flat(),
    queue: queueOf(context),
    done: doneFacts.flat(),
    doneTotals: {
      count: doneTotals?.count ?? 0,
      spentUsd: doneTotals?.spentUsd ?? 0
    },
    marks: integrationMarksOf(context),
    chatMarks: (context.chats ?? []).map(({ adapter, name, iconUrl }) => {
      return { adapter, name, iconUrl }
    }),
    workerIdentities: context.workerIdentities ?? []
  }
}

const sentenceOf = (text: string) => {
  return /[.!?:]$/u.test(text) ? text : `${text}.`
}

const workOf = ({ worker, ticket }: BoardCardFacts) => {
  return ticket === null
    ? `${worker.repository}, ${worker.topic}`
    : `${ticket.key}, ${ticket.title}`
}

const progressLineOf = (facts: BoardCardFacts) => {
  const { worker, pullRequest } = facts
  const verdict =
    pullRequest === null ? null : pullRequestVerdictOf(pullRequest)
  const pullRequestLine =
    pullRequest === null || verdict === null
      ? []
      : [
          `Pull request ${pullRequest.key} (${PULL_REQUEST_STATES[verdict.stateKey].label})${verdict.detail === undefined ? '' : `: ${verdict.detail}`}.`
        ]

  return [
    `- ${worker.name} (${statusOfWorker(worker).label}) on ${workOf(facts)}.`,
    `Now: ${sentenceOf(nowLineOf(worker, verdict))}`,
    ...pullRequestLine,
    spendLineOf(worker)
  ].join(' ')
}

const doneLineOf = (facts: BoardCardFacts) => {
  const { worker } = facts

  return `- ${worker.name} (${statusOfWorker(worker).label}) on ${workOf(facts)}. It spent ${formatUsd(worker.spentUsd)}.`
}

const queueLinesOf = (queue: QueueRead | null) => {
  if (queue === null) {
    return []
  }

  if ('failure' in queue) {
    return [`${queue.tracker} gave no queue: ${queue.failure}`]
  }

  let rank = 0
  const lines = queue.tickets
    .slice(0, QUEUE_TICKETS_SHOWN)
    .map(({ key, title, blocker }) => {
      if (blocker !== undefined) {
        return `- ${key}, ${title}. It cannot start: ${blocker}`
      }

      rank += 1

      return `${rank}. ${key}, ${title}.`
    })

  return [
    `Waiting in ${queue.tracker}: ${countOf(queue.tickets.length, 'ticket', 'tickets')}.`,
    ...lines
  ]
}

export const boardText = ({
  capacity,
  finishedDays,
  inProgress,
  queue,
  done,
  doneTotals
}: Board) => {
  return [
    `At work: ${inProgress.length} of ${capacity} places.`,
    ...inProgress.map(progressLineOf),
    ...queueLinesOf(queue),
    `Done in ${finishedDays} days: ${countOf(doneTotals.count, 'task', 'tasks')}, ${formatUsd(doneTotals.spentUsd)}.`,
    ...done.map(doneLineOf)
  ].join('\n')
}
