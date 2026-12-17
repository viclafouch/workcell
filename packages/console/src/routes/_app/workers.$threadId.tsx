import { useQuery } from '@tanstack/react-query'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { PullRequestPanel } from '#/components/pull-request/pull-request-panel.tsx'
import { SessionPanel } from '#/components/session/session-panel.tsx'
import { TicketPanel } from '#/components/ticket/ticket-panel.tsx'
import { matchIsActivePhase } from '#/constants/worker-status.ts'
import { useBoardWorker } from '#/hooks/use-workers.ts'
import { openSessionView } from '#/lib/session-views.ts'
import { getPullRequestQueryOpts } from '#/queries/pull-requests.ts'
import { getTicketQueryOpts } from '#/queries/tickets.ts'
import { getWorkerQueryOpts } from '#/queries/workers.ts'
import { workersCollection } from '#/stores/board.ts'
import { WorkerPageHeader } from './-components/worker-header.tsx'

const WorkerPage = () => {
  const { threadId } = Route.useParams()
  const boardWorker = useBoardWorker(threadId)
  const workerQuery = useQuery({
    ...getWorkerQueryOpts(threadId),
    enabled: boardWorker === undefined
  })
  const worker = boardWorker ?? workerQuery.data
  const isThreadActive =
    boardWorker !== undefined && matchIsActivePhase(boardWorker.phase)

  if (worker === undefined || worker === null) {
    return null
  }

  return (
    <SessionPanel
      key={threadId}
      harness="worker"
      threadId={threadId}
      isThreadActive={isThreadActive}
      agentName={worker.name}
      header={<WorkerPageHeader worker={worker} />}
      ticket={<TicketPanel subject={worker.subject} />}
      pullRequest={
        <PullRequestPanel
          repository={worker.repository}
          url={worker.pullRequest}
          revision={worker.pullRequestRevision}
          branch={worker.branch}
        />
      }
      interventions={worker.interventions}
      chatThreadId={worker.chatThreadId}
    />
  )
}

export const Route = createFileRoute('/_app/workers/$threadId')({
  staticData: { section: 'Workers' },
  loader: async ({ context, params }) => {
    openSessionView({ harness: 'worker', threadId: params.threadId })
    await workersCollection.preload()
    const worker =
      workersCollection.get(params.threadId) ??
      (await context.queryClient.query(getWorkerQueryOpts(params.threadId)))

    if (worker === null) {
      throw notFound()
    }

    await Promise.all([
      worker.subject === undefined
        ? null
        : context.queryClient
            .query(getTicketQueryOpts(worker.subject))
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
