import type React from 'react'
import { BotIcon } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { WorkerView } from '@workcell/core'
import { WorkerHeader } from '#/components/worker/worker-header.tsx'
import { META_LINK_CLASS } from '#/constants/link-classes.ts'
import { useWorkerTicket } from '#/hooks/use-worker-ticket.ts'
import { pullRequestOfRead } from '#/lib/reads.ts'
import { getIntegrationMarksQueryOpts } from '#/queries/marks.ts'
import { getPullRequestQueryOpts } from '#/queries/pull-requests.ts'

type WorkerPageHeaderProps = {
  worker: React.ComponentProps<typeof WorkerHeader>['worker']
}

export const WorkerPageHeader = ({ worker }: WorkerPageHeaderProps) => {
  const ticket = useWorkerTicket(worker)
  const pullRequestQuery = useQuery({
    ...getPullRequestQueryOpts(worker.pullRequest, worker.pullRequestRevision),
    select: pullRequestOfRead
  })
  const marksQuery = useQuery(getIntegrationMarksQueryOpts())

  return (
    <WorkerHeader
      worker={worker}
      ticket={ticket}
      pullRequest={pullRequestQuery.data ?? null}
      marks={marksQuery.data}
      origin={<OrchestratorThreadLink worker={worker} />}
    />
  )
}

type OrchestratorThreadLinkProps = {
  worker: Pick<WorkerView, 'originThreadId'>
}

const OrchestratorThreadLink = ({ worker }: OrchestratorThreadLinkProps) => {
  if (worker.originThreadId === undefined) {
    return null
  }

  return (
    <Link
      to="/threads/$threadId"
      params={{ threadId: worker.originThreadId }}
      className={META_LINK_CLASS}
    >
      <BotIcon aria-hidden className="size-4 shrink-0" />
      Started in an orchestrator thread
    </Link>
  )
}
