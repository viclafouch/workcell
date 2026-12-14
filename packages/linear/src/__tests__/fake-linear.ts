import { randomUUID } from 'node:crypto'
import { NetworkReadyState } from 'msw/experimental'
import { http, HttpResponse } from 'msw/http'
import { setupServer } from 'msw/node'
import { z } from 'zod'
import {
  NoFreePlaceError,
  type EntrySkill,
  type IntakeWorkers,
  type WorkerTask
} from '@workcell/core'
import { TEST_STARTER } from '@workcell/core/testing'
import { createLinearApi } from '#/linear-api.ts'
import { createTicketPoller } from '#/ticket-poller.ts'

export const LINEAR_API_KEY = 'lin_api_intake_test_key'

export const APP_CREDENTIALS = {
  clientId: 'app-client-id',
  clientSecret: 'app-client-secret'
}

const TOKEN_LIFETIME_SECONDS = 2_591_999

export const READY_LABEL = 'agent-ready'

export const INTAKE = {
  readyLabel: READY_LABEL,
  repositoryLabels: {
    'repo:app': 'acme/app',
    'repo:tooling': 'acme/tooling'
  },
  pollIntervalMs: 60_000
}

export const TODO = {
  id: 'state-todo',
  name: 'Todo',
  type: 'unstarted',
  position: 0,
  color: '#e2e2e2'
}

export const IN_PROGRESS = {
  id: 'state-in-progress',
  name: 'In Progress',
  type: 'started',
  position: 1,
  color: '#f2c94c'
}

const IN_REVIEW = {
  id: 'state-in-review',
  name: 'In Review',
  type: 'started',
  position: 2,
  color: '#0f783c'
}

const STATES = [TODO, IN_PROGRESS, IN_REVIEW]

const PRIORITY_LABELS = ['No priority', 'Urgent', 'High', 'Medium', 'Low']

const NO_PRIORITY = 0

const PRIORITY_SORT = [{ priority: { order: 'Descending' } }]

export const RETRY_AFTER_SECONDS = 30

export const REQUESTS_RESET_IN_MS = 90_000

export const COMPLEXITY_RESET_LATER_MS = 3_000_000

export const APP_TICKET = [READY_LABEL, 'repo:app']

type FakeTicket = {
  identifier: string
  labels: string[]
  state: (typeof STATES)[number]
  priority?: number
  assignee?: { name: string; avatarUrl: string | null }
  description?: string
}

export type StartedWorker = {
  task: WorkerTask
  stateAtStart: string | undefined
}

export const APP_USER_ID = 'app-user'

export type FakeSession = {
  id: string
  identifier: string
  creatorId: string
  status?: string
  isDelegated?: boolean
}

type FakeActivity = { session: string; type: string; body: string }

type FakeLinear = {
  tickets: FakeTicket[]
  sessions: FakeSession[]
  activities: FakeActivity[]
  sessionUrls: string[]
  appTokens: Set<string>
  tokenRequests: string[]
  moves: string[]
  rateLimitedAnswers: number
  requests: number
  rateLimitHeaders: Headers
}

export const fakeLinear: FakeLinear = {
  tickets: [],
  sessions: [],
  activities: [],
  sessionUrls: [],
  appTokens: new Set(),
  tokenRequests: [],
  moves: [],
  rateLimitedAnswers: 0,
  requests: 0,
  rateLimitHeaders: new Headers()
}

export function resetFakeLinear() {
  fakeLinear.tickets = []
  fakeLinear.sessions = []
  fakeLinear.activities = []
  fakeLinear.sessionUrls = []
  fakeLinear.appTokens = new Set()
  fakeLinear.tokenRequests = []
  fakeLinear.moves = []
  fakeLinear.rateLimitedAnswers = 0
  fakeLinear.requests = 0
  fakeLinear.rateLimitHeaders = new Headers({
    'retry-after': String(RETRY_AFTER_SECONDS)
  })
}

const filterSchema = z.object({
  and: z.tuple([
    z.object({
      labels: z.object({
        some: z.object({ name: z.object({ eq: z.string() }) })
      })
    }),
    z.object({
      state: z.object({ type: z.object({ in: z.array(z.string()) }) })
    })
  ])
})

const OPERATION_NAME = /(?:query|mutation) (?<name>\w+)/u

const LAST_PAGE = { hasNextPage: false, endCursor: null }

const callSchema = z.discriminatedUnion('operation', [
  z.object({
    operation: z.literal('labelledTickets'),
    variables: z.object({
      filter: filterSchema,
      sort: z.unknown(),
      startedState: z.object({ type: z.object({ eq: z.string() }) })
    })
  }),
  z.object({
    operation: z.literal('ticket'),
    variables: z.object({ key: z.string() })
  }),
  z.object({
    operation: z.literal('openAgentSessions'),
    variables: z.object({
      startedState: z.object({ type: z.object({ eq: z.string() }) })
    })
  }),
  z.object({
    operation: z.literal('agentSession'),
    variables: z.object({
      id: z.string(),
      startedState: z.object({ type: z.object({ eq: z.string() }) })
    })
  }),
  z.object({ operation: z.literal('appUser'), variables: z.object({}) }),
  z.object({
    operation: z.literal('createAgentActivity'),
    variables: z.object({
      input: z.object({
        agentSessionId: z.string(),
        content: z.object({ type: z.string(), body: z.string() })
      })
    })
  }),
  z.object({
    operation: z.literal('updateAgentSession'),
    variables: z.object({
      id: z.string(),
      input: z.object({
        addedExternalUrls: z.array(
          z.object({ label: z.string(), url: z.string() })
        )
      })
    })
  }),
  z.object({
    operation: z.literal('updateIssue'),
    variables: z.object({
      id: z.string(),
      input: z.object({ stateId: z.string() })
    })
  })
])

const requestSchema = z.object({
  query: z.string(),
  variables: z.record(z.string(), z.unknown()).default({})
})

export function uuidOf(identifier: string | undefined) {
  return `uuid-of-${identifier}`
}

function findTicket(id: string) {
  return fakeLinear.tickets.find(({ identifier }) => {
    return uuidOf(identifier) === id
  })
}

function matches(ticket: FakeTicket, filter: z.infer<typeof filterSchema>) {
  const [ready, state] = filter.and

  return (
    ticket.labels.includes(ready.labels.some.name.eq) &&
    state.state.type.in.includes(ticket.state.type)
  )
}

function urgencyOf({ priority = NO_PRIORITY }: FakeTicket) {
  return priority === NO_PRIORITY ? Infinity : priority
}

function inLinearOrder(sort: unknown, matching: FakeTicket[]) {
  return JSON.stringify(sort) === JSON.stringify(PRIORITY_SORT)
    ? matching.toSorted((left, right) => {
        return urgencyOf(left) - urgencyOf(right)
      })
    : matching.toReversed()
}

function ticketNodeOf({
  identifier,
  labels,
  state,
  priority = NO_PRIORITY,
  assignee
}: FakeTicket) {
  return {
    id: uuidOf(identifier),
    identifier,
    title: 'Fix the login',
    url: `https://linear.app/acme/issue/${identifier}`,
    priority,
    priorityLabel: PRIORITY_LABELS[priority],
    state: {
      id: state.id,
      name: state.name,
      type: state.type,
      color: state.color
    },
    labels: {
      nodes: labels.map((name) => {
        return { name, color: '#5e6ad2' }
      })
    },
    assignee: assignee ?? null
  }
}

const ENTITY_NOT_FOUND = {
  message: 'Entity not found: Issue',
  path: ['issue'],
  extensions: {
    type: 'invalid input',
    code: 'INPUT_ERROR',
    statusCode: 400,
    userError: true
  }
}

function labelledNodeOf(ticket: FakeTicket, startedType: string) {
  return {
    ...ticketNodeOf(ticket),
    team: {
      states: {
        nodes: STATES.filter(({ type }) => {
          return type === startedType
        })
      }
    }
  }
}

function sessionNodeOf(
  {
    id,
    identifier,
    creatorId,
    status = 'pending',
    isDelegated = true
  }: FakeSession,
  startedType: string
) {
  const ticket = fakeLinear.tickets.find((candidate) => {
    return candidate.identifier === identifier
  })

  return {
    id,
    status,
    creator: { id: creatorId },
    issue:
      ticket === undefined
        ? null
        : {
            ...labelledNodeOf(ticket, startedType),
            delegate: isDelegated ? { id: APP_USER_ID } : null
          }
  }
}

function answerCall(call: z.infer<typeof callSchema>) {
  if (call.operation === 'appUser') {
    return { data: { viewer: { id: APP_USER_ID } } }
  }

  if (call.operation === 'agentSession') {
    const session = fakeLinear.sessions.find(({ id }) => {
      return id === call.variables.id
    })

    return session === undefined
      ? { errors: [ENTITY_NOT_FOUND], data: null }
      : {
          data: {
            agentSession: sessionNodeOf(
              session,
              call.variables.startedState.type.eq
            )
          }
        }
  }

  if (call.operation === 'openAgentSessions') {
    const startedType = call.variables.startedState.type.eq

    return {
      data: {
        agentSessions: {
          nodes: fakeLinear.sessions.map((session) => {
            return sessionNodeOf(session, startedType)
          }),
          pageInfo: LAST_PAGE
        }
      }
    }
  }

  if (call.operation === 'createAgentActivity') {
    const { agentSessionId, content } = call.variables.input
    fakeLinear.activities.push({ session: agentSessionId, ...content })

    return {
      data: {
        agentActivityCreate: {
          success: true,
          lastSyncId: 1,
          agentActivity: { id: `activity-${fakeLinear.activities.length}` }
        }
      }
    }
  }

  if (call.operation === 'updateAgentSession') {
    fakeLinear.sessionUrls.push(
      ...call.variables.input.addedExternalUrls.map(({ url }) => {
        return url
      })
    )

    return {
      data: {
        agentSessionUpdate: {
          success: true,
          lastSyncId: 1,
          agentSession: { id: call.variables.id }
        }
      }
    }
  }

  if (call.operation === 'ticket') {
    const ticket = fakeLinear.tickets.find(({ identifier }) => {
      return identifier === call.variables.key
    })

    return ticket === undefined
      ? { errors: [ENTITY_NOT_FOUND], data: null }
      : {
          data: {
            issue: {
              ...ticketNodeOf(ticket),
              description: ticket.description ?? null
            }
          }
        }
  }

  if (call.operation === 'updateIssue') {
    const { id } = call.variables
    const { stateId } = call.variables.input
    const ticket = findTicket(id)
    const state = STATES.find((candidate) => {
      return candidate.id === stateId
    })

    if (ticket === undefined || state === undefined) {
      return { errors: [{ message: `No ticket ${id} or state ${stateId}.` }] }
    }

    ticket.state = state
    fakeLinear.moves.push(`${ticket.identifier} → ${stateId}`)

    return { data: { issueUpdate: { success: true, lastSyncId: 1 } } }
  }

  const matching = fakeLinear.tickets.filter((ticket) => {
    return matches(ticket, call.variables.filter)
  })
  const nodes = inLinearOrder(call.variables.sort, matching).map((ticket) => {
    return labelledNodeOf(ticket, call.variables.startedState.type.eq)
  })

  return { data: { issues: { nodes, pageInfo: LAST_PAGE } } }
}

const tokenRequestSchema = z.object({
  grant_type: z.literal('client_credentials'),
  scope: z.string(),
  client_id: z.literal(APP_CREDENTIALS.clientId),
  client_secret: z.literal(APP_CREDENTIALS.clientSecret)
})

export function isAppAuthorization(authorization: string | null) {
  return (
    authorization?.startsWith('Bearer ') === true &&
    fakeLinear.appTokens.has(authorization.slice('Bearer '.length))
  )
}

function matchIsAuthorized(authorization: string | null) {
  return authorization === LINEAR_API_KEY || isAppAuthorization(authorization)
}

export function revokeAppToken() {
  fakeLinear.appTokens.clear()
}

const linearHandlers = [
  http.post('https://api.linear.app/oauth/token', async ({ request }) => {
    const form = tokenRequestSchema.safeParse(
      Object.fromEntries(new URLSearchParams(await request.text()))
    )

    if (!form.success) {
      return HttpResponse.json({ error: 'invalid_client' }, { status: 401 })
    }

    fakeLinear.tokenRequests.push(form.data.scope)
    const appToken = `app-token-${randomUUID()}`
    fakeLinear.appTokens.add(appToken)

    return HttpResponse.json({
      access_token: appToken,
      token_type: 'Bearer',
      expires_in: TOKEN_LIFETIME_SECONDS,
      scope: form.data.scope.split(',').join(' ')
    })
  }),
  http.post('https://api.linear.app/graphql', async ({ request }) => {
    fakeLinear.requests += 1

    if (!matchIsAuthorized(request.headers.get('authorization'))) {
      return HttpResponse.json(
        { errors: [{ message: 'No key.' }] },
        { status: 401 }
      )
    }

    if (fakeLinear.rateLimitedAnswers > 0) {
      fakeLinear.rateLimitedAnswers -= 1

      return HttpResponse.json(
        {
          errors: [
            {
              message: 'Slow down.',
              extensions: { type: 'ratelimited', code: 'RATELIMITED' }
            }
          ]
        },
        {
          status: 429,
          headers: fakeLinear.rateLimitHeaders
        }
      )
    }

    const { query, variables } = requestSchema.parse(await request.json())

    return HttpResponse.json(
      answerCall(
        callSchema.parse({
          operation: OPERATION_NAME.exec(query)?.groups?.name,
          variables
        })
      )
    )
  })
]

export const network = setupServer(...linearHandlers)

export function listenToFakeLinear() {
  if (network.readyState === NetworkReadyState.DISABLED) {
    network.listen({ onUnhandledFrame: 'error' })
  }
}

export function stateOf(identifier: string | undefined) {
  return findTicket(uuidOf(identifier))?.state.id
}

type StartWorker = (
  workerTask: WorkerTask
) => Promise<{ name: string; isNew: boolean }>

export type PollerWorkers = IntakeWorkers

export function roomFor(startWorker: StartWorker): PollerWorkers {
  return {
    startWorker,
    freePlaces: async () => {
      return Infinity
    },
    takenInputIds: async () => {
      return new Set()
    },
    onPlaceFree: () => {
      return () => {}
    }
  }
}

export function workersWithCapacity(capacity: number) {
  const live = new Map<string, string>()
  const everStarted = new Set<string>()
  const started: string[] = []
  const listeners = new Set<() => void>()
  const firstStart = Promise.withResolvers<null>()
  let nextStart = Promise.withResolvers<null>()

  const workers: PollerWorkers = {
    startWorker: async ({ subject = '', inputId = '' }) => {
      if (everStarted.has(inputId)) {
        return { name: subject, isNew: false }
      }

      if (live.size >= capacity) {
        throw new NoFreePlaceError(capacity, [...live.values()])
      }

      live.set(inputId, subject)
      everStarted.add(inputId)
      started.push(subject)
      firstStart.resolve(null)
      nextStart.resolve(null)

      return { name: subject, isNew: true }
    },
    freePlaces: async () => {
      return capacity - live.size
    },
    takenInputIds: async () => {
      return new Set(everStarted)
    },
    onPlaceFree: (listener) => {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    }
  }

  return {
    workers,
    started,
    live: () => {
      return [...live.values()]
    },
    firstStart: firstStart.promise,
    nextStart: () => {
      nextStart = Promise.withResolvers<null>()

      return nextStart.promise
    },
    finish: (subject: string) => {
      live.delete(uuidOf(subject))

      for (const listener of listeners) {
        listener()
      }
    }
  }
}

export function openPoller(
  workers: PollerWorkers,
  { entrySkill }: { entrySkill?: EntrySkill } = {}
) {
  const lines: string[] = []
  const record = (
    { error, ...details }: Record<string, unknown>,
    message: string
  ) => {
    const reason = Error.isError(error) ? ` ${error.message}` : ''
    lines.push(`${message} ${JSON.stringify(details)}${reason}`)
  }
  const poller = createTicketPoller({
    linear: createLinearApi(LINEAR_API_KEY),
    workers,
    starter: TEST_STARTER,
    ...INTAKE,
    entrySkill,
    logger: { info: record, error: record }
  })

  return { poller, lines }
}

export function recordStarts(started: StartedWorker[]) {
  return roomFor(async (task: WorkerTask) => {
    started.push({ task, stateAtStart: stateOf(task.subject) })

    return { name: 'Alpha', isNew: true }
  })
}

export function fiveWaitingTickets() {
  return ['TASK-20', 'TASK-21', 'TASK-22', 'TASK-23', 'TASK-24'].map(
    (identifier, index) => {
      return {
        identifier,
        labels: APP_TICKET,
        state: TODO,
        priority: index + 1
      }
    }
  )
}

export async function keysInQueue(
  poller: ReturnType<typeof createTicketPoller>
) {
  const queue = await poller.tracker.queue()

  return queue.map(({ key }) => {
    return key
  })
}
