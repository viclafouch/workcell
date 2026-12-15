import { setTimeout } from 'node:timers/promises'
import { z } from 'zod'
import {
  defineCommand,
  defineHarness,
  definePlugin,
  InputRejectedError,
  type HarnessHost
} from '@tanstack/ai-harness'
import type { MCPEventOccurrence } from '@tanstack/ai-mcp/events'
import { HOST_USER } from '#/host/access.ts'

export type McpEvent = MCPEventOccurrence

export type TakenEvent = Pick<McpEvent, 'eventId' | 'name' | 'data'>

export type TakeEvent = (event: TakenEvent) => Promise<void>

export type EventTriggers = Readonly<Record<string, TakeEvent>>

type LogLine = (details: Record<string, unknown>, message: string) => void

type EventIntakeLogger = { info: LogLine; error: LogLine }

export const EVENT_THREAD = 'workcell-events'

export const TAKE_COMMAND = 'take'

const ANSWER_WITHIN_MS = 3000

const eventSchema = z.object({
  eventId: z.string(),
  name: z.string(),
  data: z.record(z.string(), z.json())
})

type CreateEventIntakeParams = {
  host: HarnessHost
  triggers: EventTriggers
  logger: EventIntakeLogger
}

function eventHarnessOf(triggers: EventTriggers, logger: EventIntakeLogger) {
  const runTrigger = async (event: TakenEvent) => {
    const take = triggers[event.name]
    const details = { eventId: event.eventId, name: event.name }

    if (take === undefined) {
      logger.info(details, 'event skipped: no trigger takes its name')

      return
    }

    try {
      await take(event)
      logger.info(details, 'event taken')
    } catch (error) {
      logger.error(
        { ...details, error },
        'event failed: the next event or the next start reads its source again'
      )
    }
  }

  return defineHarness({
    name: 'workcell/events',
    plugins: () => {
      return [
        definePlugin({
          name: 'workcell/event-triggers',
          setup: () => {
            return {
              commands: {
                [TAKE_COMMAND]: defineCommand({
                  description: 'Run the trigger of an MCP event.',
                  input: eventSchema,
                  run: runTrigger
                })
              }
            }
          }
        })
      ]
    }
  })
}

function isConflict(error: unknown) {
  return (
    error instanceof InputRejectedError &&
    error.receipt.status === 'rejected' &&
    error.receipt.reason === 'conflict'
  )
}

export function createEventIntake({
  host,
  triggers,
  logger
}: CreateEventIntakeParams) {
  const harness = eventHarnessOf(triggers, logger)

  const openThread = async () => {
    return host.open(harness, { user: HOST_USER, threadId: EVENT_THREAD })
  }

  const runInThread = async ({ eventId, name, data }: TakenEvent) => {
    await using session = await openThread()

    try {
      await session.runCommand({
        name: TAKE_COMMAND,
        input: { eventId, name, data },
        inputId: eventId
      })
    } catch (error) {
      if (!isConflict(error)) {
        throw error
      }

      logger.error(
        { eventId, name },
        'event skipped: an earlier event has its id and another payload'
      )
    }
  }

  const storeAndRun = async (event: TakenEvent) => {
    try {
      await runInThread(event)

      return { error: null }
    } catch (error) {
      logger.error(
        { eventId: event.eventId, name: event.name, error },
        'event not stored: its service sends it again'
      )

      return { error }
    }
  }

  return {
    names: Object.keys(triggers),
    resume: async () => {
      try {
        await using session = await openThread()
        await session.whenIdle()
      } catch (error) {
        logger.error({ error }, 'events not run: the next event runs them')
      }
    },
    take: async (event: TakenEvent) => {
      const settled = await Promise.race([
        storeAndRun(event),
        setTimeout(ANSWER_WITHIN_MS, null, { ref: false })
      ])

      if (settled !== null && settled.error !== null) {
        throw new Error(`The event ${event.eventId} was not stored.`, {
          cause: settled.error
        })
      }
    }
  }
}

export type EventIntake = ReturnType<typeof createEventIntake>
