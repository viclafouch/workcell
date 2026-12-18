import {
  LinearDocument,
  type Attachment,
  type Issue,
  type IssueLabel,
  type PageInfo,
  type User,
  type WorkflowState
} from '@linear/sdk'

export function firstState<State extends Pick<WorkflowState, 'position'>>(
  states: readonly State[]
) {
  return states.toSorted((left, right) => {
    return left.position - right.position
  })[0]
}

export const STARTED_STATE_TYPE = 'started'

export const BACKLOG_STATE_TYPE = 'backlog'

const NO_PRIORITY = 0

export const TICKETS_PER_PAGE = 50

const LABELS_PER_TICKET = 50

export type LabelledTicketsFilterParams = {
  readyLabel: string
  stateTypes: readonly string[]
}

type TicketNode = Pick<
  Issue,
  'id' | 'identifier' | 'title' | 'url' | 'priority' | 'priorityLabel'
> & {
  state: Pick<WorkflowState, 'id' | 'name' | 'type' | 'color'>
  labels: { nodes: Pick<IssueLabel, 'name' | 'color'>[] }
  assignee: Pick<User, 'name' | 'avatarUrl'> | null
}

export type LabelledTicketNode = TicketNode & {
  team: { states: { nodes: Pick<WorkflowState, 'id' | 'position'>[] } }
}

export type TicketDetailsNode = TicketNode & Pick<Issue, 'description'>

export type Page<Node> = {
  nodes: Node[]
  pageInfo: Pick<PageInfo, 'hasNextPage' | 'endCursor'>
}

export type LabelledTicketsPage = { issues: Page<LabelledTicketNode> }

export type LabelledTicketsVariables = LinearDocument.IssuesQueryVariables & {
  startedState: LinearDocument.WorkflowStateFilter
}

export const PRIORITY_ORDER: LinearDocument.IssueSortInput[] = [
  { priority: { order: LinearDocument.PaginationSortOrder.Descending } }
]

export const STARTED_STATE: LinearDocument.WorkflowStateFilter = {
  type: { eq: STARTED_STATE_TYPE }
}

type LinearTicketFields = Pick<Issue, 'id' | 'identifier' | 'title' | 'url'> & {
  state: Pick<WorkflowState, 'id' | 'name' | 'type' | 'color'>
  priority: string | undefined
  labels: Pick<IssueLabel, 'name' | 'color'>[]
  assignee: { name: string; avatarUrl: string | undefined } | undefined
}

export type LinearTicket = LinearTicketFields & {
  startedStateId: string | undefined
}

export type LinearTicketDetails = LinearTicketFields & {
  description: string
}

export type ResetTicket = Pick<Issue, 'id' | 'identifier'> & {
  state: Pick<WorkflowState, 'id' | 'type' | 'name'>
  labels: Pick<IssueLabel, 'id' | 'name'>[]
  attachments: Pick<Attachment, 'id' | 'url'>[]
  backlogState: Pick<WorkflowState, 'id' | 'name' | 'position'> | undefined
}

export const TICKET_FIELDS = `id
      identifier
      title
      url
      priority
      priorityLabel
      state { id name type color }
      labels(first: ${LABELS_PER_TICKET}) { nodes { name color } }
      assignee { name avatarUrl }`

export const LABELLED_TICKETS_QUERY = `query labelledTickets($filter: IssueFilter, $sort: [IssueSortInput!], $first: Int, $after: String, $startedState: WorkflowStateFilter) {
  issues(filter: $filter, sort: $sort, first: $first, after: $after) {
    nodes {
      ${TICKET_FIELDS}
      team { states(filter: $startedState) { nodes { id position } } }
    }
    pageInfo { hasNextPage endCursor }
  }
}`

export const TICKET_QUERY = `query ticket($key: String!) {
  issue(id: $key) {
    ${TICKET_FIELDS}
    description
  }
}`

export const TICKET_KEY = /^[A-Z][A-Z0-9]*-\d+$/u

export function labelledTicketsFilter({
  readyLabel,
  stateTypes
}: LabelledTicketsFilterParams): LinearDocument.IssueFilter {
  return {
    and: [
      { labels: { some: { name: { eq: readyLabel } } } },
      { state: { type: { in: [...stateTypes] } } }
    ]
  }
}

export function ticketFieldsOf({
  id,
  identifier,
  title,
  url,
  priority,
  priorityLabel,
  state,
  labels,
  assignee
}: TicketNode): LinearTicketFields {
  return {
    id,
    identifier,
    title,
    url,
    state,
    priority: priority === NO_PRIORITY ? undefined : priorityLabel,
    labels: labels.nodes,
    assignee:
      assignee === null
        ? undefined
        : { name: assignee.name, avatarUrl: assignee.avatarUrl ?? undefined }
  }
}

export function linearTicketOf(node: LabelledTicketNode): LinearTicket {
  return {
    ...ticketFieldsOf(node),
    startedStateId: firstState(node.team.states.nodes)?.id
  }
}
