import type React from 'react'
import { ExternalLinkIcon } from 'lucide-react'
import type {
  IntegrationMark as IntegrationMarkShape,
  PullRequestDetails,
  TicketDetails
} from '@workcell/core'
import { IntegrationMark } from '#/components/marks/integration-mark.tsx'
import { PullRequestStatePill } from '#/components/pull-request/pull-request-state-pill.tsx'
import { TicketStateBadge } from '#/components/ticket/ticket-state-badge.tsx'

type ChipLinkProps = {
  href: string
  label: string
  mark: IntegrationMarkShape | null | undefined
  children: React.ReactNode
}

const ChipLink = ({ href, label, mark, children }: ChipLinkProps) => {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex h-8 max-w-full min-w-0 items-center gap-2 overflow-hidden rounded-md border px-2 text-sm text-foreground hover:bg-muted"
    >
      {mark === null || mark === undefined ? null : (
        <IntegrationMark mark={mark} />
      )}
      <span className="shrink-0 font-semibold">{label}</span>
      {children}
      <ExternalLinkIcon
        aria-hidden
        className="size-3 shrink-0 text-muted-foreground"
      />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  )
}

type TicketChipProps = {
  ticket: TicketDetails | null
  mark: IntegrationMarkShape | null | undefined
}

export const TicketChip = ({ ticket, mark }: TicketChipProps) => {
  if (ticket === null) {
    return null
  }

  return (
    <ChipLink href={ticket.url} label={ticket.key} mark={mark}>
      <TicketStateBadge state={ticket.state} />
    </ChipLink>
  )
}

type PullRequestChipProps = {
  pullRequest: PullRequestDetails | null
  mark: IntegrationMarkShape | null | undefined
}

export const PullRequestChip = ({
  pullRequest,
  mark
}: PullRequestChipProps) => {
  if (pullRequest === null) {
    return null
  }

  return (
    <ChipLink href={pullRequest.url} label={pullRequest.key} mark={mark}>
      <PullRequestStatePill pullRequest={pullRequest} size="sm" />
    </ChipLink>
  )
}
