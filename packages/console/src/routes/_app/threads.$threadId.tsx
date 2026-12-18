import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { SessionPanel } from '#/components/session/session-panel.tsx'
import { useIsOrchestratorThreadActive } from '#/hooks/use-host-status.ts'
import { useWorkers } from '#/hooks/use-workers.ts'
import { openSessionView } from '#/lib/session-views.ts'
import { preloadChatThread } from '#/queries/chat.ts'
import {
  listOrchestratorThreadsQueryOpts,
  titleOfThread
} from '#/queries/orchestrator-threads.ts'
import { StartedWorkers } from './-components/started-workers.tsx'

const OrchestratorThreadPage = () => {
  const { threadId } = Route.useParams()
  const isThreadActive = useIsOrchestratorThreadActive(threadId)
  const orchestratorThreadsQuery = useQuery(listOrchestratorThreadsQueryOpts())
  const workers = useWorkers()
  const thread = orchestratorThreadsQuery.data?.find((candidate) => {
    return candidate.threadId === threadId
  })
  const startedWorkers = workers.filter(({ originThreadId }) => {
    return originThreadId === threadId
  })

  return (
    <SessionPanel
      key={threadId}
      harness="orchestrator"
      threadId={threadId}
      isThreadActive={isThreadActive}
      header={
        <div className="flex flex-col gap-1.5">
          <p className="text-sm text-muted-foreground">
            A thread with the orchestrator
          </p>
          <h1
            dir="auto"
            className="line-clamp-2 max-w-measure text-xl leading-tight font-semibold sm:text-2xl"
          >
            {thread === undefined
              ? 'Orchestrator thread'
              : titleOfThread(thread)}
          </h1>
        </div>
      }
      startedWorkers={<StartedWorkers workers={startedWorkers} />}
    />
  )
}

export const Route = createFileRoute('/_app/threads/$threadId')({
  staticData: { section: 'Orchestrator threads', crumb: 'Thread' },
  loader: async ({ context, params }) => {
    openSessionView({ harness: 'orchestrator', threadId: params.threadId })
    await Promise.all([
      preloadChatThread(context.queryClient, params.threadId),
      context.queryClient
        .query(listOrchestratorThreadsQueryOpts())
        .catch(() => {
          return null
        })
    ])
  },
  head: () => {
    return { meta: [{ title: 'Orchestrator thread' }] }
  },
  component: OrchestratorThreadPage
})
