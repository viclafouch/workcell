import type { AnyHarness, HarnessHost } from '@tanstack/ai-harness'
import { feedbackReportsOf, type FeedbackOptions } from '#/feedback/feedback.ts'
import { createRecentFeedback } from '#/feedback/recent-feedback.ts'
import { HOST_USER } from '#/host/access.ts'

const SESSIONS_READ_FOR_FEEDBACK = 50

type OpenWorkcellFeedbackParams = {
  feedback: FeedbackOptions | undefined
  sandboxes: Readonly<Record<string, unknown>>
}

async function feedbackOfRecentSessions(
  host: HarnessHost,
  harnesses: readonly (AnyHarness | undefined)[]
) {
  const { entries } = await host.sessions.list({
    user: HOST_USER,
    limit: SESSIONS_READ_FOR_FEEDBACK
  })
  const reports = await Promise.all(
    entries.map(async (entry) => {
      const owner = harnesses.find((candidate) => {
        return candidate?.name === entry.harness
      })

      if (owner === undefined) {
        return []
      }

      const observed = await host.observe(owner, {
        user: HOST_USER,
        threadId: entry.threadId
      })
      const snapshot = await observed.snapshot()

      return feedbackReportsOf(snapshot.plugins)
    })
  )

  return reports.flat()
}

export function openWorkcellFeedback({
  feedback,
  sandboxes
}: OpenWorkcellFeedbackParams) {
  const recentFeedback = createRecentFeedback()

  return {
    options: {
      ...feedback,
      privateNames: [
        ...Object.keys(sandboxes),
        ...(feedback?.privateNames ?? [])
      ],
      deliver: recentFeedback.deliverThrough(feedback?.deliver)
    },
    recentReader: (
      host: HarnessHost,
      harnesses: readonly (AnyHarness | undefined)[]
    ) => {
      return async () => {
        return recentFeedback.listRecentFeedback(async () => {
          return feedbackOfRecentSessions(host, harnesses)
        })
      }
    }
  }
}
