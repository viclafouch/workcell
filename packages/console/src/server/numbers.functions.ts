import { z } from 'zod'
import { createServerFn } from '@tanstack/react-start'
import { PERIOD_DAYS, PERIODS } from '#/lib/numbers.ts'

const periodInputSchema = z.object({ period: z.enum(PERIODS) })

const EPOCH = Temporal.Instant.fromEpochMilliseconds(0)

export const listFinishedTasks = createServerFn({ method: 'GET' })
  .validator(periodInputSchema)
  .handler(async ({ context, data }) => {
    const now = Temporal.Now.zonedDateTimeISO('UTC')
    const days = PERIOD_DAYS[data.period]
    const since = days === null ? EPOCH : now.subtract({ days }).toInstant()

    return {
      since: since.epochMilliseconds,
      until: now.epochMilliseconds,
      tasks: await context.workers.finished(since)
    }
  })
