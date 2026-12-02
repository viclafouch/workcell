import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { PullRequestPanel } from '#/components/pull-request/pull-request-panel.tsx'
import { SessionPanel } from '#/components/session/session-panel.tsx'
import { TicketPanel } from '#/components/ticket/ticket-panel.tsx'
import { useIsThreadActive } from '#/hooks/use-host-status.ts'
import { openSessionView } from '#/lib/session-views.ts'
import { getPullRequestQueryOpts } from '#/queries/pull-requests.ts'
import { getTicketQueryOpts } from '#/queries/tickets.ts'
import { getWorkerQueryOpts } from '#/queries/workers.ts'
import { WorkerHeader } from './-components/worker-header.tsx'

const WorkerPage = () => {
  const { threadId } = Route.useParams()
  const workerQuery = useSuspenseQuery(getWorkerQueryOpts(threadId))
  const isThreadActive = useIsThreadActive('worker', threadId)
  if (workerQuery.data === null) {
    return null
  }

  return (
    <SessionPanel
      key={threadId}
      harness="worker"
      threadId={threadId}
      isThreadActive={isThreadActive}
      agentName={workerQuery.data.name}
      header={<WorkerHeader worker={workerQuery.data} />}
      ticket={
        <TicketPanel
          subject={workerQuery.data.subject}
          workerActiveAt={workerQuery.data.lastActiveAt}
        />
      }
      pullRequest={
        <PullRequestPanel
          repository={workerQuery.data.repository}
          url={workerQuery.data.pullRequest}
          revision={workerQuery.data.pullRequestRevision}
          branch={workerQuery.data.branch}
        />
      }
      interventions={workerQuery.data.interventions}
    />
  )
}

export const Route = createFileRoute('/_app/workers/$threadId')({
  staticData: { section: 'Workers' },
  loader: async ({ context, params }) => {
    openSessionView({ harness: 'worker', threadId: params.threadId })
    const worker = await context.queryClient.query(
      getWorkerQueryOpts(params.threadId)
    )

    if (worker === null) {
      throw notFound()
    }

    await Promise.all([
      worker.subject === undefined
        ? null
        : context.queryClient
            .query(getTicketQueryOpts(worker.subject, worker.lastActiveAt))
            .catch(() => {
              return null
            }),
      worker.pullRequest === undefined
        ? null
        : context.queryClient
            .query(
              getPullRequestQueryOpts(
                worker.pullRequest,
                worker.pullRequestRevision
              )
            )
            .catch(() => {
              return null
            })
    ])

    return { crumb: worker.name }
  },
  head: ({ loaderData }) => {
    return { meta: [{ title: loaderData?.crumb ?? 'Worker' }] }
  },
  component: WorkerPage
})
