import type React from 'react'
import {
  ActivityIcon,
  BotIcon,
  ExternalLinkIcon,
  FolderGit2Icon,
  GitBranchIcon
} from 'lucide-react'
import { Link } from '@tanstack/react-router'
import type { WorkerView } from '@workcell/core'
import { Hint } from '#/components/status/hint.tsx'
import { StatusPill } from '#/components/status/status-pill.tsx'
import { SpendMeter } from '#/components/worker/spend-meter.tsx'
import { statusOfWorker } from '#/constants/worker-status.ts'
import { PullRequestChip, TicketChip, WorkerTitle } from './work-chips.tsx'

const META_LINK_CLASS = 'link inline-flex min-w-0 items-center gap-1'

type OutLinkProps = {
  href: string | undefined
  icon: React.ReactNode
  children: React.ReactNode
}

const OutLink = ({ href, icon, children }: OutLinkProps) => {
  if (href === undefined) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1">
        {icon}
        {children}
      </span>
    )
  }

  return (
    <a href={href} target="_blank" rel="noreferrer" className={META_LINK_CLASS}>
      {icon}
      {children}
      <ExternalLinkIcon aria-hidden className="size-3 shrink-0" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  )
}

type WorkerHeaderProps = {
  worker: WorkerView & {
    traceUrl?: string
    repositoryUrl?: string
    branchUrl?: string
  }
}

export const WorkerHeader = ({ worker }: WorkerHeaderProps) => {
  const status = statusOfWorker(worker)
  const cause =
    worker.outcome?.cause ??
    (status.tone === 'failed' ? status.hint : undefined)

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="flex flex-wrap items-center gap-3">
          <span dir="auto" className="font-semibold">
            {worker.name}
          </span>
          <StatusPill status={status} />
        </p>
        <SpendMeter spentUsd={worker.spentUsd} budgetUsd={worker.budgetUsd} />
      </div>
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-6">
        <WorkerTitle worker={worker} />
        <p className="flex flex-wrap items-center gap-2 empty:hidden md:shrink-0 md:justify-end">
          <TicketChip worker={worker} />
          <PullRequestChip worker={worker} />
        </p>
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <Hint label="The repository it works in">
          <span className="inline-flex min-w-0">
            <OutLink
              href={worker.repositoryUrl}
              icon={<FolderGit2Icon aria-hidden className="size-4 shrink-0" />}
            >
              <span dir="auto" className="truncate">
                {worker.repository}
              </span>
            </OutLink>
          </span>
        </Hint>
        {worker.branch === undefined ? null : (
          <Hint label={`The branch it pushes to: ${worker.branch}`}>
            <span className="inline-flex min-w-0">
              <OutLink
                href={worker.branchUrl}
                icon={<GitBranchIcon aria-hidden className="size-4 shrink-0" />}
              >
                <code className="max-w-64 truncate">{worker.branch}</code>
              </OutLink>
            </span>
          </Hint>
        )}
        {worker.originThreadId === undefined ? null : (
          <Link
            to="/threads/$threadId"
            params={{ threadId: worker.originThreadId }}
            className={META_LINK_CLASS}
          >
            <BotIcon aria-hidden className="size-4 shrink-0" />
            Started in a bot thread
          </Link>
        )}
        {worker.traceUrl === undefined ? null : (
          <OutLink
            href={worker.traceUrl}
            icon={<ActivityIcon aria-hidden className="size-4 shrink-0" />}
          >
            Trace of its turns
          </OutLink>
        )}
      </p>
      {cause === undefined ? null : (
        <p
          data-status={status.tone}
          className="line-clamp-3 max-w-measure text-sm text-status"
        >
          {cause}
        </p>
      )}
    </div>
  )
}
