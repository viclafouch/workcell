import type {
  FeedbackReport,
  IntegrationMark,
  PullRequests,
  Tracker,
  WorkerBoard,
  WorkerView
} from '@workcell/core'

export const HARNESS_NAMES = ['worker', 'orchestrator'] as const

export type HarnessName = (typeof HARNESS_NAMES)[number]

type HarnessRoute = (request: Request) => Promise<Response>

export type ConsoleBrand = {
  name: string
  logoUrl?: string
}

export type IntegrationMarks = {
  tracker: IntegrationMark | null
  pullRequests: IntegrationMark | null
}

export type ChatMark = {
  adapter: string
  name: string
  iconUrl: string
}

export type ChatPerson = {
  userId: string
  name: string
  avatarUrl?: string
}

type ChatThreadMessage = {
  inputId: string
  authorId: string
  sentAt: number
  isMe: boolean
  text: string
}

export type ChatThreadDetails = {
  place: { name?: string; isDM: boolean; isPrivate: boolean; url?: string }
  workspace?: { name: string; url: string }
  threadUrl?: string
  people: readonly ChatPerson[]
  messages: readonly ChatThreadMessage[]
}

export type ConsoleChat = ChatMark & {
  orchestrator?: () => Promise<ChatPerson | null>
  person?: (userId: string) => Promise<ChatPerson | null>
  describe?: (threadId: string) => Promise<ChatThreadDetails>
  threadUrl?: (threadId: string) => Promise<string | undefined>
}

export type WorkerIdentity = {
  name: string
  iconUrl?: string
}

export type ConsoleLogger = {
  error: (bindings: object, message: string) => void
}

export type ConsoleContext = {
  brand: ConsoleBrand
  chats?: readonly ConsoleChat[]
  workerIdentities?: readonly WorkerIdentity[]
  logger: ConsoleLogger
  harness: {
    worker: HarnessRoute
    orchestrator?: HarnessRoute
  }
  workers: {
    capacity: number
    finishedDays: number
    board: () => WorkerBoard | Promise<WorkerBoard>
    view: () => Promise<WorkerView[]>
    find: (threadId: string) => Promise<WorkerView | null>
    finished: (since: Temporal.Instant) => Promise<WorkerView[]>
    inspect: () => Promise<WorkerView[]>
    diff: (threadId: string) => Promise<string | null>
  }
  feedback: {
    recent: () => FeedbackReport[] | Promise<FeedbackReport[]>
  }
  tracker?: Tracker
  pullRequests?: PullRequests
  traceUrl?: (threadId: string) => string
}
