import { LinearDocument, type AgentSession, type User } from '@linear/sdk'
import { readAllPages, ticketApiOf } from '#/linear-api.ts'
import type { LinearAppCredentials } from '#/linear-auth.ts'
import { openLinear, type LinearConnection } from '#/linear-connection.ts'
import {
  linearTicketOf,
  STARTED_STATE,
  TICKET_FIELDS,
  TICKETS_PER_PAGE,
  type LabelledTicketNode,
  type LinearTicket,
  type Page
} from '#/linear-queries.ts'

const { AgentActivityType, AgentSessionStatus } = LinearDocument

type SessionActivityType =
  | typeof AgentActivityType.Thought
  | typeof AgentActivityType.Elicitation
  | typeof AgentActivityType.Response
  | typeof AgentActivityType.Error

export type SessionActivity = { type: SessionActivityType; body: string }

export type SessionUrl = LinearDocument.AgentSessionExternalUrlInput

type SessionIssueNode = LabelledTicketNode & {
  delegate: Pick<User, 'id'> | null
}

type AgentSessionNode = Pick<AgentSession, 'id' | 'status'> & {
  creator: Pick<User, 'id'> | null
  issue: SessionIssueNode | null
}

export type LinearSession = {
  id: string
  creatorId: string | undefined
  isDelegated: boolean
  ticket: LinearTicket
}

const OPEN_STATUSES = new Set<string>([
  AgentSessionStatus.Pending,
  AgentSessionStatus.Active,
  AgentSessionStatus.AwaitingInput
])

const SESSION_FIELDS = `id
    status
    creator { id }
    issue {
      ${TICKET_FIELDS}
      delegate { id }
      team { states(filter: $startedState) { nodes { id position } } }
    }`

const AGENT_SESSIONS_QUERY = `query openAgentSessions($first: Int, $after: String, $startedState: WorkflowStateFilter) {
  agentSessions(first: $first, after: $after) {
    nodes { ${SESSION_FIELDS} }
    pageInfo { hasNextPage endCursor }
  }
}`

const AGENT_SESSION_QUERY = `query agentSession($id: String!, $startedState: WorkflowStateFilter) {
  agentSession(id: $id) { ${SESSION_FIELDS} }
}`

const APP_USER_QUERY = `query appUser {
  viewer { id }
}`

function agentSessionApiOf({ callLinear, linear }: LinearConnection) {
  let appUserId: Promise<string> | null = null

  const askAppUserId = async () => {
    const { viewer } = await callLinear<{ viewer: Pick<User, 'id'> }>(
      APP_USER_QUERY
    )

    return viewer.id
  }

  const readAppUserId = async () => {
    appUserId ??= askAppUserId()
    const pending = appUserId

    try {
      return await pending
    } catch (error) {
      if (appUserId === pending) {
        appUserId = null
      }

      throw error
    }
  }

  const sessionOf = async ({
    id,
    creator,
    issue
  }: AgentSessionNode): Promise<LinearSession | undefined> => {
    if (issue === null) {
      return undefined
    }

    return {
      id,
      creatorId: creator?.id,
      isDelegated: issue.delegate?.id === (await readAppUserId()),
      ticket: linearTicketOf(issue)
    }
  }

  const session = async (id: string) => {
    const { agentSession } = await callLinear<{
      agentSession: AgentSessionNode
    }>(AGENT_SESSION_QUERY, { id, startedState: STARTED_STATE })

    return sessionOf(agentSession)
  }

  const delegatedSessions = async (stateTypes: readonly string[]) => {
    const nodes = await readAllPages(async (after) => {
      const { agentSessions } = await callLinear<{
        agentSessions: Page<AgentSessionNode>
      }>(AGENT_SESSIONS_QUERY, {
        first: TICKETS_PER_PAGE,
        after,
        startedState: STARTED_STATE
      })

      return agentSessions
    })
    const sessions = await Promise.all(
      nodes
        .filter(({ status }) => {
          return OPEN_STATUSES.has(status)
        })
        .map(sessionOf)
    )

    return sessions.filter((open): open is LinearSession => {
      return (
        open !== undefined &&
        open.isDelegated &&
        stateTypes.includes(open.ticket.state.type)
      )
    })
  }

  const postActivity = async (
    agentSessionId: string,
    content: SessionActivity
  ) => {
    const { success } = await linear.createAgentActivity({
      agentSessionId,
      content
    })

    if (!success) {
      throw new Error(
        `Linear did not post the ${content.type} activity in the agent session ${agentSessionId}.`
      )
    }
  }

  const addSessionUrl = async (agentSessionId: string, url: SessionUrl) => {
    const { success } = await linear.updateAgentSession(agentSessionId, {
      addedExternalUrls: [url]
    })

    if (!success) {
      throw new Error(
        `Linear did not add ${url.url} to the agent session ${agentSessionId}.`
      )
    }
  }

  return { session, delegatedSessions, postActivity, addSessionUrl }
}

export function createLinearAppApi(credentials: LinearAppCredentials) {
  const connection = openLinear(credentials)

  return {
    ...ticketApiOf(connection),
    ...agentSessionApiOf(connection),
    authorizedFetch: connection.authorizedFetch
  }
}

export type LinearAppApi = ReturnType<typeof createLinearAppApi>
