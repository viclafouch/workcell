import type { PullRequestRead } from '#/server/pull-request-read.ts'
import type { TicketRead } from '#/server/ticket-read.ts'

export const ticketOfRead = (read: TicketRead | null | undefined) => {
  return read !== null && read !== undefined && 'ticket' in read
    ? read.ticket
    : null
}

export const pullRequestOfRead = (read: PullRequestRead | null | undefined) => {
  return read !== null && read !== undefined && 'pullRequest' in read
    ? read.pullRequest
    : null
}
