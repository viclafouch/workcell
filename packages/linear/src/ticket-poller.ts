import { z } from 'zod'
import type { HarnessUser } from '@tanstack/ai-harness'
import {
  createTicketIntake,
  type EntrySkill,
  type IntakeLogger,
  type IntakeTicket,
  type IntakeWorkers,
  type TakeEvent,
  type Ticket
} from '@workcell/core'
import type {
  LinearApi,
  LinearTicket,
  LinearTicketDetails
} from './linear-api.ts'
import { LINEAR_MARK } from './linear-mark.ts'
import { ticketTask, ticketWayIn } from './prompts/linear.ts'
import { LINEAR_EVENTS } from './webhooks/linear-bridge.ts'

const CLAIMABLE_STATE_TYPES = ['backlog', 'unstarted']

const STARTED_STATE_TYPE = 'started'

const CLOSED_STATE_TYPES = new Set(['completed', 'canceled', 'duplicate'])

const TRACKER_NAME = 'Linear'

type ReadTicketsParams = { withStarted: boolean }

const labelsChangedSchema = z.object({ labels: z.array(z.string()) })

type TicketPollerParams = {
  linear: LinearApi
  workers: IntakeWorkers
  starter: HarnessUser
  readyLabel: string
  repositoryLabels: Readonly<Record<string, string>>
  logger: IntakeLogger
  pollIntervalMs?: number
  entrySkill?: EntrySkill
}

function ticketOf({
  identifier,
  title,
  url,
  state,
  labels,
  assignee,
  priority
}: LinearTicket | LinearTicketDetails): Ticket {
  return {
    key: identifier,
    title,
    url,
    state: {
      name: state.name,
      category: CLOSED_STATE_TYPES.has(state.type) ? 'closed' : 'open',
      color: state.color
    },
    labels: labels.map(({ name, color }) => {
      return { name, color }
    }),
    assignees: assignee === undefined ? [] : [assignee],
    priority
  }
}

export function createTicketPoller({
  linear,
  workers,
  starter,
  readyLabel,
  repositoryLabels,
  pollIntervalMs,
  logger,
  entrySkill
}: TicketPollerParams) {
  const repositoryOf = ({ labels }: LinearTicket) => {
    const label = labels.find(({ name }) => {
      return Object.hasOwn(repositoryLabels, name)
    })

    return label === undefined ? undefined : repositoryLabels[label.name]
  }

  const intakeTicketOf = (ticket: LinearTicket): IntakeTicket => {
    const { id, identifier, state, startedStateId } = ticket
    const repository = repositoryOf(ticket)
    const fields = { inputId: id, ticket: ticketOf(ticket) }

    if (repository === undefined) {
      return {
        ...fields,
        blocker: `It needs a repository label: ${Object.keys(repositoryLabels).join(', ')}.`
      }
    }

    if (startedStateId === undefined) {
      return {
        ...fields,
        blocker: 'Its team has no started state to move it to.'
      }
    }

    return {
      ...fields,
      start: {
        task: {
          starter,
          repository,
          task: ticketTask({ ...ticket, repository }),
          subject: identifier
        },
        claim:
          state.type === STARTED_STATE_TYPE
            ? undefined
            : async () => {
                await linear.moveTicket(id, startedStateId)

                return async () => {
                  await linear.moveTicket(id, state.id)
                }
              }
      }
    }
  }

  const readTickets = async ({ withStarted }: ReadTicketsParams) => {
    const tickets = await linear.labelledTickets({
      readyLabel,
      stateTypes: withStarted
        ? [...CLAIMABLE_STATE_TYPES, STARTED_STATE_TYPE]
        : CLAIMABLE_STATE_TYPES
    })

    return tickets.map(intakeTicketOf)
  }

  const readTicket = async (key: string) => {
    const ticket = await linear.ticket(key)

    return ticket === undefined
      ? null
      : { ...ticketOf(ticket), description: ticket.description }
  }

  const intake = createTicketIntake({
    source: {
      name: TRACKER_NAME,
      wayIn: ticketWayIn({
        readyLabel,
        repositoryLabels,
        tracker: TRACKER_NAME
      }),
      mark: LINEAR_MARK,
      readTickets,
      readTicket
    },
    workers,
    pollIntervalMs,
    logger,
    entrySkill
  })

  const takeLabels: TakeEvent = async ({ data }) => {
    if (labelsChangedSchema.parse(data).labels.includes(readyLabel)) {
      await intake.pollOnce()
    }
  }

  return {
    ...intake,
    triggers: { [LINEAR_EVENTS.ticketLabelsChanged]: takeLabels }
  }
}
