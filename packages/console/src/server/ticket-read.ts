import type { TicketDetails } from '@workcell/core'
import type { ConsoleContext } from './console-context.ts'

export type TicketRead =
  | { tracker: string; ticket: TicketDetails | null }
  | { tracker: string; failure: string }

export const readTicket = async (
  { tracker, logger }: Pick<ConsoleContext, 'tracker' | 'logger'>,
  key: string
): Promise<TicketRead | null> => {
  if (tracker === undefined) {
    return null
  }

  try {
    return { tracker: tracker.name, ticket: await tracker.ticket(key) }
  } catch (error) {
    logger.error(
      { error, tracker: tracker.name, key },
      'The tracker gave no ticket.'
    )

    return {
      tracker: tracker.name,
      failure: Error.isError(error) ? error.message : String(error)
    }
  }
}
