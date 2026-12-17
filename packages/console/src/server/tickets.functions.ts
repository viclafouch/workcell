import { z } from 'zod'
import { createServerFn } from '@tanstack/react-start'
import { readTicket } from './ticket-read.ts'

const ticketInputSchema = z.object({ key: z.string().min(1) })

export const getTicket = createServerFn({ method: 'GET' })
  .validator(ticketInputSchema)
  .handler(({ context, data }) => {
    return readTicket(context, data.key)
  })
