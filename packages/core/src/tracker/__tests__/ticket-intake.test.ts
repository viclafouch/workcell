import { describe, expect, it } from 'vitest'
import { TEST_STARTER } from '#/testing/test-doubles.ts'
import {
  createTicketIntake,
  type IntakeTicket,
  type TicketSource
} from '#/tracker/ticket-intake.ts'
import type { Ticket, TicketDetails } from '#/tracker/ticket.ts'

const SILENT_INTAKE_LOGGER = {
  info: () => {},
  error: () => {}
}

function ticketOf(key: string): Ticket {
  return {
    key,
    title: `The ticket ${key}`,
    url: `https://tracker.test/${key}`,
    state: { name: 'Todo', category: 'open' },
    labels: [],
    assignees: []
  }
}

function waitingTicket(key: string): IntakeTicket {
  return {
    inputId: key,
    ticket: ticketOf(key),
    blocker: 'It needs a repository label.'
  }
}

function startableTicket(key: string): IntakeTicket {
  return {
    inputId: key,
    ticket: ticketOf(key),
    start: {
      task: { starter: TEST_STARTER, repository: 'acme/app', task: key }
    }
  }
}

function fakeTracker(firstTickets: IntakeTicket[]) {
  let tickets = firstTickets
  let refusal: Error | null = null
  const reads = { tickets: 0, ticket: 0 }
  const source: TicketSource = {
    name: 'Tracker',
    wayIn: 'A label on a ticket',
    readTickets: async () => {
      reads.tickets += 1

      if (refusal !== null) {
        throw refusal
      }

      return tickets
    },
    readTicket: async (key): Promise<TicketDetails | null> => {
      reads.ticket += 1

      if (refusal !== null) {
        throw refusal
      }

      return { ...ticketOf(key), description: `What ${key} asks.` }
    }
  }

  return {
    source,
    reads,
    serve: (next: IntakeTicket[]) => {
      tickets = next
    },
    refuse: (error: Error | null) => {
      refusal = error
    }
  }
}

function fakeWorkers({ freePlaces = 0, failedStarts = 0 } = {}) {
  const started: string[] = []
  let failuresLeft = failedStarts

  return {
    started,
    workers: {
      startWorker: async ({ inputId }: { inputId?: string }) => {
        if (failuresLeft > 0) {
          failuresLeft -= 1

          throw new Error('Unknown command: start-ticket')
        }

        started.push(inputId ?? '')

        return { name: 'Alpha', isNew: true }
      },
      freePlaces: async () => {
        return freePlaces
      },
      onPlaceFree: () => {
        return () => {}
      },
      takenInputIds: async () => {
        return new Set(started)
      }
    }
  }
}

function keysOf(rows: readonly { key: string }[]) {
  return rows.map(({ key }) => {
    return key
  })
}

describe('the queue of a tracker', () => {
  it('shows the tickets of the last read, so a page reads the queue with no tracker read', async () => {
    const tracker = fakeTracker([waitingTicket('T-1'), waitingTicket('T-2')])
    const intake = createTicketIntake({
      source: tracker.source,
      workers: fakeWorkers().workers,
      logger: SILENT_INTAKE_LOGGER
    })

    await intake.pollOnce()
    const readsAfterThePoll = tracker.reads.tickets

    expect(keysOf(intake.tracker.queue.rows.toArray)).toStrictEqual([
      'T-1',
      'T-2'
    ])
    expect(tracker.reads.tickets).toBe(readsAfterThePoll)
  })

  it('keeps the last queue and names the refusal when the tracker refuses a read', async () => {
    const tracker = fakeTracker([waitingTicket('T-1')])
    const intake = createTicketIntake({
      source: tracker.source,
      workers: fakeWorkers().workers,
      logger: SILENT_INTAKE_LOGGER
    })
    await intake.pollOnce()

    tracker.refuse(new Error('The tracker spent its budget.'))

    await expect(intake.pollOnce()).rejects.toThrow('spent its budget')

    expect(keysOf(intake.tracker.queue.rows.toArray)).toStrictEqual(['T-1'])
    expect(intake.tracker.queue.failure.get()).toBe(
      'The tracker spent its budget.'
    )
  })

  it('takes a ticket out of the queue at the poll that starts its worker', async () => {
    const tracker = fakeTracker([startableTicket('T-1'), waitingTicket('T-2')])
    const intake = createTicketIntake({
      source: tracker.source,
      workers: fakeWorkers({ freePlaces: 1 }).workers,
      logger: SILENT_INTAKE_LOGGER
    })

    await intake.pollOnce()

    expect(keysOf(intake.tracker.queue.rows.toArray)).toStrictEqual(['T-2'])
  })
})

describe('a ticket whose worker failed to start', () => {
  it('shows the cause, then starts at the next poll with no host restart', async () => {
    const tracker = fakeTracker([startableTicket('T-1')])
    const fake = fakeWorkers({ freePlaces: 1, failedStarts: 1 })
    const intake = createTicketIntake({
      source: tracker.source,
      workers: fake.workers,
      logger: SILENT_INTAKE_LOGGER
    })

    await intake.pollOnce()
    const [failed] = intake.tracker.queue.rows.toArray

    expect(failed?.startFailure).toBe('Unknown command: start-ticket')
    expect(failed?.blocker).toBeUndefined()

    await intake.pollOnce()

    expect(fake.started).toStrictEqual(['T-1'])
    expect(intake.tracker.queue.rows.toArray).toStrictEqual([])
  })

  it('starts at the first poll after a host restart, with no cause kept', async () => {
    const tracker = fakeTracker([startableTicket('T-1')])
    const failing = createTicketIntake({
      source: tracker.source,
      workers: fakeWorkers({ freePlaces: 1, failedStarts: 1 }).workers,
      logger: SILENT_INTAKE_LOGGER
    })
    await failing.pollOnce()

    const restarted = fakeWorkers({ freePlaces: 1 })
    const intake = createTicketIntake({
      source: tracker.source,
      workers: restarted.workers,
      logger: SILENT_INTAKE_LOGGER
    })
    await intake.readQueue()

    expect(intake.tracker.queue.rows.toArray[0]?.startFailure).toBeUndefined()

    await intake.pollOnce()

    expect(restarted.started).toStrictEqual(['T-1'])
  })
})

describe('the poll of a tracker', () => {
  it('follows the tracker while every place is taken', async () => {
    const tracker = fakeTracker([waitingTicket('T-1'), startableTicket('T-2')])
    const intake = createTicketIntake({
      source: tracker.source,
      workers: fakeWorkers({ freePlaces: 0 }).workers,
      logger: SILENT_INTAKE_LOGGER,
      pollIntervalMs: 10
    })
    await using _loop = intake.start()

    await expect
      .poll(() => {
        return keysOf(intake.tracker.queue.rows.toArray)
      })
      .toStrictEqual(['T-1', 'T-2'])

    tracker.serve([startableTicket('T-2')])

    await expect
      .poll(() => {
        return keysOf(intake.tracker.queue.rows.toArray)
      })
      .toStrictEqual(['T-2'])
  })
})

describe('the tickets of a tracker', () => {
  it('reads a ticket once, and keeps it when the tracker refuses the next read', async () => {
    const tracker = fakeTracker([])
    const intake = createTicketIntake({
      source: tracker.source,
      workers: fakeWorkers().workers,
      logger: SILENT_INTAKE_LOGGER
    })

    const first = await intake.tracker.ticket('T-7')
    tracker.refuse(new Error('The tracker spent its budget.'))
    const second = await intake.tracker.ticket('T-7')

    expect(second).toStrictEqual(first)
    expect(second?.description).toBe('What T-7 asks.')
    expect(tracker.reads.ticket).toBe(1)
  })

  it('takes the newest title and state of a ticket from each poll', async () => {
    const tracker = fakeTracker([])
    const intake = createTicketIntake({
      source: tracker.source,
      workers: fakeWorkers().workers,
      logger: SILENT_INTAKE_LOGGER
    })
    await intake.tracker.ticket('T-7')

    tracker.serve([
      {
        ...waitingTicket('T-7'),
        ticket: { ...ticketOf('T-7'), title: 'A sharper title' }
      }
    ])
    await intake.pollOnce()

    expect(intake.tracker.tickets.rows.get('T-7')).toMatchObject({
      title: 'A sharper title',
      description: 'What T-7 asks.'
    })
  })
})
