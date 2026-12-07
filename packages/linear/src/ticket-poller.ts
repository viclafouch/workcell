import { z } from 'zod'
import type { HarnessUser } from '@tanstack/ai-harness'
import {
  createTicketIntake,
  type EntrySkill,
  type IntakeLogger,
  type IntakeWorkers,
  type TakeEvent
} from '@workcell/core'
import type { LinearApi } from './linear-api.ts'
import { LINEAR_MARK } from './linear-mark.ts'
import {
  intakeTicketOf,
  stateTypesOf,
  ticketReader,
  TRACKER_NAME
} from './linear-ticket.ts'
import { ticketWayIn, type RepositoryLabels } from './prompts/linear.ts'
import { LINEAR_EVENTS } from './webhooks/linear-bridge.ts'

type ReadTicketsParams = { withStarted: boolean }

const labelsChangedSchema = z.object({ labels: z.array(z.string()) })

type TicketPollerParams = {
  linear: LinearApi
  workers: IntakeWorkers
  starter: HarnessUser
  readyLabel: string
  repositoryLabels: RepositoryLabels
  logger: IntakeLogger
  pollIntervalMs?: number
  entrySkill?: EntrySkill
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
  const readTickets = async (read: ReadTicketsParams) => {
    const tickets = await linear.labelledTickets({
      readyLabel,
      stateTypes: stateTypesOf(read)
    })

    return tickets.map((ticket) => {
      return intakeTicketOf({
        ticket,
        inputId: ticket.id,
        starter,
        repositoryLabels,
        linear
      })
    })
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
      readTicket: ticketReader(linear)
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
