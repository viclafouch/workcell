import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { FeedbackList } from '#/components/feedback/feedback-list.tsx'
import { useWorkers } from '#/hooks/use-workers.ts'
import { listFeedbackQueryOpts } from '#/queries/feedback.ts'

const FeedbackPage = () => {
  const feedbackQuery = useSuspenseQuery(listFeedbackQueryOpts())
  const workers = useWorkers()
  const workerThreadIds = new Set(
    workers.map(({ threadId }) => {
      return threadId
    })
  )

  return (
    <div className="page">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl leading-tight font-semibold">
          What got in their way
        </h1>
        <p className="max-w-measure text-muted-foreground">
          Each report is a tool, a skill or a limit that an agent hit during a
          task.
        </p>
      </div>
      <FeedbackList
        reports={feedbackQuery.data}
        showsThread
        workerThreadIds={workerThreadIds}
      />
    </div>
  )
}

export const Route = createFileRoute('/_app/feedback')({
  staticData: { section: 'Overview', crumb: 'Feedback' },
  loader: ({ context }) => {
    return context.queryClient.query(listFeedbackQueryOpts())
  },
  head: () => {
    return { meta: [{ title: 'Feedback of the agents' }] }
  },
  component: FeedbackPage
})
