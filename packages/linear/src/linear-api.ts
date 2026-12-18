import { InvalidInputLinearError } from '@linear/sdk'
import { openLinear, type LinearConnection } from './linear-connection.ts'
import {
  BACKLOG_STATE_TYPE,
  firstState,
  LABELLED_TICKETS_QUERY,
  labelledTicketsFilter,
  linearTicketOf,
  PRIORITY_ORDER,
  STARTED_STATE,
  TICKET_KEY,
  TICKET_QUERY,
  ticketFieldsOf,
  TICKETS_PER_PAGE,
  type LabelledTicketsFilterParams,
  type LabelledTicketsPage,
  type LabelledTicketsVariables,
  type LinearTicket,
  type LinearTicketDetails,
  type Page,
  type ResetTicket,
  type TicketDetailsNode
} from './linear-queries.ts'

export async function readAllPages<Node>(
  readPage: (after: string | undefined) => Promise<Page<Node>>,
  after?: string
): Promise<Node[]> {
  const { nodes, pageInfo } = await readPage(after)
  const { hasNextPage, endCursor } = pageInfo

  return hasNextPage && endCursor !== null && endCursor !== undefined
    ? [...nodes, ...(await readAllPages(readPage, endCursor))]
    : nodes
}

export function ticketApiOf(connection: LinearConnection) {
  const { callLinear, linear } = connection

  const labelledTickets = async (
    filter: LabelledTicketsFilterParams
  ): Promise<LinearTicket[]> => {
    const nodes = await readAllPages(async (after) => {
      const variables: LabelledTicketsVariables = {
        filter: labelledTicketsFilter(filter),
        sort: PRIORITY_ORDER,
        first: TICKETS_PER_PAGE,
        after,
        startedState: STARTED_STATE
      }
      const { issues } = await callLinear<LabelledTicketsPage>(
        LABELLED_TICKETS_QUERY,
        variables
      )

      return issues
    })

    return nodes.map(linearTicketOf)
  }

  const ticket = async (
    key: string
  ): Promise<LinearTicketDetails | undefined> => {
    if (!TICKET_KEY.test(key)) {
      return undefined
    }

    try {
      const { issue } = await callLinear<{ issue: TicketDetailsNode }>(
        TICKET_QUERY,
        { key }
      )

      return { ...ticketFieldsOf(issue), description: issue.description ?? '' }
    } catch (error) {
      if (error instanceof InvalidInputLinearError) {
        return undefined
      }

      throw error
    }
  }

  const moveTicket = async (id: string, stateId: string) => {
    const { success } = await linear.updateIssue(id, { stateId })

    if (!success) {
      throw new Error(`Linear did not move ${id} to the state ${stateId}.`)
    }
  }

  const readResetTicket = async (identifier: string): Promise<ResetTicket> => {
    const issue = await linear.issue(identifier)
    const [state, labels, attachments, backlogStates] = await Promise.all([
      issue.state,
      issue.labels(),
      issue.attachments(),
      linear.workflowStates({
        filter: {
          team: { id: { eq: issue.teamId } },
          type: { eq: BACKLOG_STATE_TYPE }
        }
      })
    ])

    if (state === undefined) {
      throw new Error(`Linear gave no state to ${identifier}.`)
    }

    return {
      id: issue.id,
      identifier: issue.identifier,
      state,
      labels: labels.nodes,
      attachments: attachments.nodes,
      backlogState: firstState(backlogStates.nodes)
    }
  }

  const removeLabel = async (id: string, labelId: string) => {
    const { success } = await linear.issueRemoveLabel(id, labelId)

    if (!success) {
      throw new Error(`Linear did not remove the label ${labelId} of ${id}.`)
    }
  }

  const deleteAttachment = async (id: string) => {
    const { success } = await linear.deleteAttachment(id)

    if (!success) {
      throw new Error(`Linear did not delete the attachment ${id}.`)
    }
  }

  const teamKeys = async () => {
    const teams = await linear.paginate((variables) => {
      return linear.teams(variables)
    }, {})

    return teams.map(({ key }) => {
      return key
    })
  }

  return {
    labelledTickets,
    ticket,
    teamKeys,
    moveTicket,
    readResetTicket,
    removeLabel,
    deleteAttachment,
    [Symbol.dispose]: connection[Symbol.dispose]
  }
}

export function createLinearApi(apiKey: string) {
  return ticketApiOf(openLinear(apiKey))
}

export type LinearApi = ReturnType<typeof createLinearApi>
