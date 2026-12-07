import { z } from 'zod'
import { LinearDocument } from '@linear/sdk'
import {
  createTicketIntake,
  type EntrySkill,
  type IntakeLogger,
  type IntakeTicket,
  type IntakeWorkers,
  type ListedWorker,
  type MessageWorkerParams,
  type TakeEvent
} from '@workcell/core'
import { LINEAR_MARK } from '#/linear-mark.ts'
import {
  intakeTicketOf,
  stateTypesOf,
  ticketOf,
  ticketReader,
  TRACKER_NAME
} from '#/linear-ticket.ts'
import {
  delegateHint,
  delegationAck,
  delegationRefusal,
  delegationWayIn,
  delegatorBlocker,
  workerFinishedLine,
  writerRefusal,
  type RepositoryLabels
} from '#/prompts/linear.ts'
import { LINEAR_EVENTS } from '#/webhooks/linear-bridge.ts'
import type {
  LinearAppApi,
  LinearSession,
  SessionActivity
} from './agent-session-api.ts'
import { sessionInputId } from './session-input.ts'

const { AgentActivityType } = LinearDocument

const DELEGATION_STATE_TYPES = stateTypesOf({ withStarted: true })

const createdSchema = z.object({
  session: z.string(),
  ticket: z.string().optional()
})

const promptedSchema = z.object({
  session: z.string(),
  activity: z.string(),
  author: z.string(),
  message: z.string()
})

export type DelegationWorkers = IntakeWorkers & {
  readWorkers: (
    withArchived?: boolean
  ) => Promise<
    readonly Pick<ListedWorker, 'threadId' | 'inputId' | 'name' | 'outcome'>[]
  >
  messageWorker: (params: MessageWorkerParams) => Promise<void>
}

type DelegationIntakeParams = {
  linear: LinearAppApi
  workers: DelegationWorkers
  allowedStarters: readonly string[]
  repositoryLabels: RepositoryLabels
  logger: IntakeLogger
  pollIntervalMs?: number
  entrySkill?: EntrySkill
}

export function createDelegationIntake({
  linear,
  workers,
  allowedStarters,
  repositoryLabels,
  logger,
  pollIntervalMs,
  entrySkill
}: DelegationIntakeParams) {
  const matchIsStarter = (userId: string | undefined): userId is string => {
    return userId !== undefined && allowedStarters.includes(userId)
  }

  const intakeTicketOfSession = ({
    id,
    creatorId,
    ticket
  }: LinearSession): IntakeTicket => {
    const inputId = sessionInputId(id)

    return matchIsStarter(creatorId)
      ? intakeTicketOf({
          ticket,
          inputId,
          starter: { id: creatorId },
          repositoryLabels,
          linear
        })
      : {
          inputId,
          ticket: ticketOf(ticket),
          blocker: delegatorBlocker(creatorId)
        }
  }

  const answerOf = (
    session: LinearSession | undefined,
    ticket: string
  ): SessionActivity => {
    if (session === undefined || !session.isDelegated) {
      return { type: AgentActivityType.Response, body: delegateHint(ticket) }
    }

    if (!matchIsStarter(session.creatorId)) {
      return { type: AgentActivityType.Error, body: delegationRefusal() }
    }

    const intakeTicket = intakeTicketOfSession(session)

    return 'blocker' in intakeTicket
      ? { type: AgentActivityType.Error, body: intakeTicket.blocker }
      : {
          type: AgentActivityType.Thought,
          body: delegationAck(session.ticket.identifier)
        }
  }

  const intake = createTicketIntake({
    source: {
      name: TRACKER_NAME,
      wayIn: delegationWayIn({ repositoryLabels, tracker: TRACKER_NAME }),
      mark: LINEAR_MARK,
      readTickets: async () => {
        const sessions = await linear.delegatedSessions(DELEGATION_STATE_TYPES)

        return sessions.map(intakeTicketOfSession)
      },
      readTicket: ticketReader(linear)
    },
    workers,
    pollIntervalMs,
    logger,
    entrySkill
  })

  const pollInBackground = async (session: string) => {
    try {
      await intake.pollOnce()
    } catch (error) {
      logger.error(
        { error, session },
        'delegated tickets not read: the next poll reads them'
      )
    }
  }

  const takeDelegation: TakeEvent = async ({ data }) => {
    const { session, ticket = 'this ticket' } = createdSchema.parse(data)

    await linear.postActivity(
      session,
      answerOf(await linear.session(session), ticket)
    )
    void pollInBackground(session)
  }

  const takePrompt: TakeEvent = async ({ data }) => {
    const { session, activity, author, message } = promptedSchema.parse(data)

    if (!matchIsStarter(author)) {
      await linear.postActivity(session, {
        type: AgentActivityType.Error,
        body: writerRefusal()
      })

      return
    }

    const inputId = sessionInputId(session)
    const known = await workers.readWorkers(true)
    const worker = known.find((candidate) => {
      return candidate.inputId === inputId
    })

    if (worker === undefined) {
      logger.info(
        { session },
        'agent session prompt with no worker yet: nobody reads it'
      )

      return
    }

    if (worker.outcome !== undefined) {
      await linear.postActivity(session, {
        type: AgentActivityType.Response,
        body: workerFinishedLine(worker.name)
      })

      return
    }

    await workers.messageWorker({
      threadId: worker.threadId,
      sender: { id: author },
      inputId: activity,
      message
    })
  }

  return {
    ...intake,
    triggers: {
      [LINEAR_EVENTS.sessionCreated]: takeDelegation,
      [LINEAR_EVENTS.sessionPrompted]: takePrompt
    }
  }
}
