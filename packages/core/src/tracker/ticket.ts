import { withoutVirtualProps, type LiveRows } from '#/live/live-rows.ts'

export type TicketStateCategory = 'open' | 'closed'

export type TicketState = {
  name: string
  category: TicketStateCategory
  color?: string
}

export type TicketLabel = {
  name: string
  color?: string
}

export type TicketPerson = {
  name: string
  avatarUrl?: string
}

export type Ticket = {
  key: string
  title: string
  url: string
  state: TicketState
  labels: TicketLabel[]
  assignees: TicketPerson[]
  priority?: string
}

export type QueuedTicket = Ticket & {
  blocker?: string
  startFailure?: string
}

export type QueueRow = QueuedTicket & {
  place: number
}

export type TicketDetails = Ticket & {
  description: string
}

export type IntegrationMark = {
  name: string
  iconUrl: string
  color?: string
}

export type Tracker = {
  name: string
  mark?: IntegrationMark
  queue: LiveRows<QueueRow>
  tickets: LiveRows<TicketDetails>
  ticket: (key: string) => Promise<TicketDetails | null>
}

export function ticketsInLine(queue: LiveRows<QueueRow>): QueuedTicket[] {
  return queue.rows.toArray
    .toSorted((left, right) => {
      return left.place - right.place
    })
    .map((row) => {
      const { place: _place, ...ticket } = withoutVirtualProps(row)

      return ticket
    })
}
