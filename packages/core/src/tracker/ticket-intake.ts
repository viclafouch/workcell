import { setTimeout } from 'node:timers/promises'
import { startLoop } from '#/host/loop.ts'
import { createLiveRows, withoutVirtualProps } from '#/live/live-rows.ts'
import { wayInFact } from '#/prompts/orchestrator.ts'
import { NoFreePlaceError, type WorkerTask } from '#/workers/workers.ts'
import {
  ticketsInLine,
  type IntegrationMark,
  type QueueRow,
  type Ticket,
  type TicketDetails,
  type Tracker
} from './ticket.ts'

type LogLine = (details: Record<string, unknown>, message: string) => void

export type IntakeLogger = { info: LogLine; error: LogLine }

type ReleaseClaim = () => Promise<void>

export type TicketStart = {
  task: Omit<WorkerTask, 'inputId'>
  claim?: () => Promise<ReleaseClaim>
}

export type IntakeTicket = {
  inputId: string
  ticket: Ticket
} & ({ blocker: string } | { start: TicketStart })

export type TicketSource = {
  name: string
  wayIn: string
  mark?: IntegrationMark
  readTickets: (read: { withStarted: boolean }) => Promise<IntakeTicket[]>
  readTicket: (key: string) => Promise<TicketDetails | null>
}

export type IntakeWorkers = {
  startWorker: (
    workerTask: WorkerTask
  ) => Promise<{ name: string; isNew: boolean }>
  freePlaces: () => Promise<number>
  onPlaceFree: (listener: () => void) => () => void
  takenInputIds: () => Promise<ReadonlySet<string>>
}

export type EntrySkill = {
  skill: string
  input: (ticket: Ticket) => string
}

type PollEnd = 'open' | 'full'

type TicketIntakeParams = {
  source: TicketSource
  workers: IntakeWorkers
  logger: IntakeLogger
  pollIntervalMs?: number
  entrySkill?: EntrySkill
}

export function createTicketIntake({
  source,
  workers,
  pollIntervalMs,
  logger,
  entrySkill
}: TicketIntakeParams) {
  const failedStarts = new Map<string, string>()
  const queue = createLiveRows<QueueRow>({
    id: `${source.name}/queue`,
    getKey: ({ key }) => {
      return key
    }
  })
  const tickets = createLiveRows<TicketDetails>({
    id: `${source.name}/tickets`,
    getKey: ({ key }) => {
      return key
    }
  })
  const ticketReads = new Map<string, Promise<TicketDetails | null>>()
  tickets.replace([])

  const blockerOf = (ticket: IntakeTicket) => {
    const failure = failedStarts.get(ticket.inputId)

    if (failure !== undefined) {
      return `Its worker failed to start, and the host tries again at its next start: ${failure}`
    }

    return 'blocker' in ticket ? ticket.blocker : undefined
  }

  const keepNewestTickets = (read: readonly IntakeTicket[]) => {
    for (const { ticket } of read) {
      const known = tickets.live.rows.get(ticket.key)

      if (known !== undefined) {
        tickets.upsert({ ...withoutVirtualProps(known), ...ticket })
      }
    }
  }

  const untakenTickets = async (options: { withStarted: boolean }) => {
    try {
      const [read, taken] = await Promise.all([
        source.readTickets(options),
        workers.takenInputIds()
      ])
      keepNewestTickets(read)

      return read.filter(({ inputId }) => {
        return !taken.has(inputId)
      })
    } catch (error) {
      queue.fail(error)
      throw error
    }
  }

  const showQueue = (
    untaken: readonly IntakeTicket[],
    started: ReadonlySet<string>
  ) => {
    queue.replace(
      untaken
        .filter(({ inputId }) => {
          return !started.has(inputId)
        })
        .map((ticket, place) => {
          return { ...ticket.ticket, blocker: blockerOf(ticket), place }
        })
    )
  }

  const readTicketOnce = async (key: string) => {
    try {
      return await source.readTicket(key)
    } finally {
      ticketReads.delete(key)
    }
  }

  const readTicket = async (key: string) => {
    const known = tickets.live.rows.get(key)

    if (known !== undefined) {
      return withoutVirtualProps(known)
    }

    const reading = ticketReads.get(key) ?? readTicketOnce(key)
    ticketReads.set(key, reading)
    const ticket = await reading

    if (ticket !== null) {
      tickets.upsert(ticket)
    }

    return ticket
  }

  const startTicket = async (
    { inputId, ticket }: IntakeTicket,
    { task, claim }: TicketStart
  ) => {
    const release = await claim?.()

    try {
      const { name, isNew } = await workers.startWorker({
        ...task,
        ...(entrySkill && {
          entrySkill: entrySkill.skill,
          task: entrySkill.input(ticket)
        }),
        inputId
      })
      logger.info(
        { ticket: ticket.key, worker: name, isNew },
        'ticket worker ready'
      )

      return isNew
    } catch (error) {
      await release?.()

      throw error
    }
  }

  const readAndStart = async ({
    withStarted = false
  } = {}): Promise<PollEnd> => {
    const untaken = await untakenTickets({ withStarted })
    const started = new Set<string>()
    const startable = untaken.flatMap((ticket) => {
      return 'start' in ticket && blockerOf(ticket) === undefined
        ? [{ ticket, start: ticket.start }]
        : []
    })

    try {
      return await startTickets(startable, started)
    } finally {
      showQueue(untaken, started)
    }
  }

  const startTickets = async (
    startable: { ticket: IntakeTicket; start: TicketStart }[],
    started: Set<string>
  ): Promise<PollEnd> => {
    if (startable.length === 0) {
      return 'open'
    }

    let freePlaces = await workers.freePlaces()

    for (const { ticket, start } of startable) {
      if (freePlaces === 0) {
        return 'full'
      }

      try {
        // oxlint-disable-next-line no-await-in-loop -- the tickets start one at a time, in the order of the queue
        const isNew = await startTicket(ticket, start)
        started.add(ticket.inputId)

        if (isNew) {
          freePlaces -= 1
        }
      } catch (error) {
        if (error instanceof NoFreePlaceError) {
          return 'full'
        }

        failedStarts.set(
          ticket.inputId,
          Error.isError(error) ? error.message : String(error)
        )
        logger.error(
          { ticket: ticket.ticket.key, error },
          'ticket not taken: it keeps its state, and the host tries it again at its next start'
        )
      }
    }

    return freePlaces === 0 ? 'full' : 'open'
  }

  let polling = Promise.resolve<unknown>(null)

  const afterThePollBefore = async <Result>(read: () => Promise<Result>) => {
    const previous = polling
    const { promise, resolve } = Promise.withResolvers<null>()
    polling = promise

    try {
      await previous

      return await read()
    } finally {
      resolve(null)
    }
  }

  const pollOnce = async (read: { withStarted?: boolean } = {}) => {
    return afterThePollBefore(async () => {
      return readAndStart(read)
    })
  }

  const run = async (signal: AbortSignal) => {
    let shouldReadStarted = true
    let placeFreed = Promise.withResolvers<null>()
    const wake = () => {
      placeFreed.resolve(null)
    }
    const stopListening = workers.onPlaceFree(wake)
    signal.addEventListener('abort', wake, { once: true })

    try {
      while (!signal.aborted) {
        placeFreed = Promise.withResolvers<null>()
        let end: PollEnd = 'open'

        try {
          // oxlint-disable-next-line no-await-in-loop -- the poll reads once per interval
          end = await pollOnce({ withStarted: shouldReadStarted })
          shouldReadStarted &&= end === 'full'
        } catch (error) {
          logger.error({ error }, 'ticket poll failed')
        }

        // oxlint-disable-next-line no-await-in-loop -- the poll waits for the next interval, or for a place that frees
        await Promise.race(
          end === 'full' || pollIntervalMs === undefined
            ? [placeFreed.promise]
            : [
                placeFreed.promise,
                setTimeout(pollIntervalMs, null, { signal }).catch(() => {
                  return null
                })
              ]
        )
      }
    } finally {
      stopListening()
    }
  }

  const tracker: Tracker = {
    name: source.name,
    mark: source.mark,
    queue: queue.live,
    tickets: tickets.live,
    ticket: readTicket
  }
  const readQueue = async () => {
    return afterThePollBefore(async () => {
      showQueue(await untakenTickets({ withStarted: false }), new Set())

      return ticketsInLine(queue.live)
    })
  }

  return {
    pollOnce,
    readQueue,
    tracker,
    wayIn: {
      fact: wayInFact(source.wayIn, pollIntervalMs),
      tracker
    },
    start: () => {
      return startLoop(run)
    }
  }
}
