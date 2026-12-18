import type { HarnessUser } from '@tanstack/ai-harness'
import type { IntakeTicket, Ticket } from '@workcell/core'
import type { LinearApi } from './linear-api.ts'
import {
  STARTED_STATE_TYPE,
  type LinearTicket,
  type LinearTicketDetails
} from './linear-queries.ts'
import {
  repositoryLabelList,
  ticketTask,
  type RepositoryLabels
} from './prompts/linear.ts'

export const TRACKER_NAME = 'Linear'

const CLAIMABLE_STATE_TYPES = ['backlog', 'unstarted']

const CLOSED_STATE_TYPES = new Set(['completed', 'canceled', 'duplicate'])

type StateTypesParams = { withStarted: boolean }

export function stateTypesOf({ withStarted }: StateTypesParams) {
  return withStarted
    ? [...CLAIMABLE_STATE_TYPES, STARTED_STATE_TYPE]
    : CLAIMABLE_STATE_TYPES
}

type IntakeTicketParams = {
  ticket: LinearTicket
  inputId: string
  starter: HarnessUser
  repositoryLabels: RepositoryLabels
  linear: Pick<LinearApi, 'moveTicket'>
}

export function ticketOf({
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

export function ticketReader(linear: Pick<LinearApi, 'ticket'>) {
  return async (key: string) => {
    const ticket = await linear.ticket(key)

    return ticket === undefined
      ? null
      : { ...ticketOf(ticket), description: ticket.description }
  }
}

function repositoryOf(
  { labels }: LinearTicket,
  repositoryLabels: RepositoryLabels
) {
  const label = labels.find(({ name }) => {
    return Object.hasOwn(repositoryLabels, name)
  })

  return label === undefined ? undefined : repositoryLabels[label.name]
}

export function intakeTicketOf({
  ticket,
  inputId,
  starter,
  repositoryLabels,
  linear
}: IntakeTicketParams): IntakeTicket {
  const { id, identifier, state, startedStateId } = ticket
  const repository = repositoryOf(ticket, repositoryLabels)
  const fields = { inputId, ticket: ticketOf(ticket) }

  if (repository === undefined) {
    return {
      ...fields,
      blocker: `It needs a repository label: ${repositoryLabelList(repositoryLabels)}.`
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
