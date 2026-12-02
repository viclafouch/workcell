import type React from 'react'
import { useQuery } from '@tanstack/react-query'
import type { IntegrationMark as IntegrationMarkShape } from '@workcell/core'
import { ChatMarkIcon } from '#/components/chat/chat-mark-icon.tsx'
import { IntegrationMark } from '#/components/marks/integration-mark.tsx'
import { Hint } from '#/components/status/hint.tsx'
import { useWorkerTicket } from '#/hooks/use-worker-ticket.ts'
import { chatAdapterOf } from '#/lib/chat-input.ts'
import { getChatMarksQueryOpts } from '#/queries/chat.ts'
import { getIntegrationMarksQueryOpts } from '#/queries/marks.ts'
import type { BoardWorker } from './board-worker.ts'

type OutLinkProps = {
  href: string
  label: string
  children: React.ReactNode
}

const OutLink = ({ href, label, children }: OutLinkProps) => {
  return (
    <Hint label={label}>
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        aria-label={`${label} (opens in a new tab)`}
        className="press relative z-10 grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:focus-ring [&_img]:size-4"
      >
        {children}
      </a>
    </Hint>
  )
}

type MarkProps = {
  mark: IntegrationMarkShape | null | undefined
  fallback: string
}

const Mark = ({ mark, fallback }: MarkProps) => {
  return mark === null || mark === undefined ? (
    <span aria-hidden className="text-label font-semibold">
      {fallback}
    </span>
  ) : (
    <IntegrationMark mark={mark} />
  )
}

type WorkerLinksProps = {
  worker: BoardWorker
}

export const WorkerLinks = ({ worker }: WorkerLinksProps) => {
  const ticket = useWorkerTicket(worker)
  const marksQuery = useQuery(getIntegrationMarksQueryOpts())
  const chatMarksQuery = useQuery(getChatMarksQueryOpts())
  const chatAdapter =
    worker.chatThreadId === undefined
      ? null
      : chatAdapterOf(worker.chatThreadId)
  const chatMark = chatMarksQuery.data?.find(({ adapter }) => {
    return adapter === chatAdapter
  })

  return (
    <span className="flex items-center justify-end gap-0.5">
      {ticket === null ? null : (
        <OutLink
          href={ticket.url}
          label={`${ticket.key} in ${marksQuery.data?.tracker?.name ?? 'the tracker'}`}
        >
          <Mark mark={marksQuery.data?.tracker} fallback="T" />
        </OutLink>
      )}
      {worker.pullRequest === undefined ? null : (
        <OutLink href={worker.pullRequest} label="Its pull request">
          <Mark mark={marksQuery.data?.pullRequests} fallback="PR" />
        </OutLink>
      )}
      {worker.chatThreadUrl === null ? null : (
        <OutLink
          href={worker.chatThreadUrl}
          label={`Its thread in ${chatMark?.name ?? 'the chat'}`}
        >
          {chatMark === undefined ? (
            <span aria-hidden className="text-label font-semibold">
              #
            </span>
          ) : (
            <ChatMarkIcon chatMark={chatMark} />
          )}
        </OutLink>
      )}
    </span>
  )
}
