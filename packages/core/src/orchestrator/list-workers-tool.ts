import { z } from 'zod'
import { toolDefinition } from '@tanstack/ai'
import type { HarnessRunContext } from '@tanstack/ai-harness'
import { ORCHESTRATOR_TOOLS_TEXT } from '#/prompts/orchestrator.ts'
import { taskOutcomeSchema } from '#/session/metadata.ts'
import { clippedText, openWaitsOf } from '#/workers/people/worker-reply.ts'
import { WORKER_PHASES } from '#/workers/view/worker-phases.ts'
import { LIST_WORKERS } from './worker-tool-names.ts'
import {
  liveSummarySchema,
  workerSummarySchema,
  type WorkerToolsParams
} from './worker-tool-shared.ts'

const FINISHED_SHOWN = 10

const REPORT_MAX = 600

const liveWorkerSchema = liveSummarySchema.extend({ status: z.string() })

const finishedWorkerSchema = workerSummarySchema
  .pick({
    name: true,
    repository: true,
    topic: true,
    subject: true,
    spentUsd: true,
    budgetUsd: true,
    branch: true,
    pullRequest: true,
    report: true
  })
  .extend({
    outcome: taskOutcomeSchema
      .pick({ value: true, cause: true })
      .extend({ endedAt: z.iso.datetime() })
  })

const queuedTicketSchema = z.object({
  tracker: z.string(),
  key: z.string(),
  title: z.string(),
  url: z.string(),
  place: z.number(),
  blocker: z.string().optional(),
  startFailure: z.string().optional()
})

function instantOf(epochMilliseconds: number) {
  return Temporal.Instant.fromEpochMilliseconds(epochMilliseconds).toString()
}

export function listWorkersTool({
  workers,
  waysIn,
  viewWorkers,
  isStarter
}: WorkerToolsParams) {
  return toolDefinition({
    name: LIST_WORKERS,
    description: ORCHESTRATOR_TOOLS_TEXT.listWorkers,
    replay: 'safe',
    inputSchema: z.strictObject({}),
    outputSchema: z.object({
      liveCount: z.number(),
      workers: z.array(liveWorkerSchema),
      finished: z.array(finishedWorkerSchema),
      queue: z.array(queuedTicketSchema),
      freePlaces: z.number(),
      you: z.object({ isAllowedStarter: z.boolean() })
    }),
    metadata: {
      title: 'List the workers',
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    }
  }).server<HarnessRunContext>(async (_input, { context }) => {
    const views = await viewWorkers()
    const live = await Promise.all(
      views
        .filter(({ outcome }) => {
          return outcome === undefined
        })
        .map(async (view) => {
          return {
            ...liveSummarySchema.parse(view),
            waits: await openWaitsOf(view, workers.lastReply),
            status: WORKER_PHASES[view.phase].label
          }
        })
    )
    const finished = views
      .flatMap(({ outcome, ...view }) => {
        return outcome === undefined ? [] : [{ ...view, outcome }]
      })
      .toSorted((left, right) => {
        return right.outcome.changedAt - left.outcome.changedAt
      })
      .slice(0, FINISHED_SHOWN)
      .map(({ outcome, ...view }) => {
        return {
          ...finishedWorkerSchema.omit({ outcome: true }).parse(view),
          report:
            view.report === undefined
              ? undefined
              : clippedText(view.report, REPORT_MAX),
          outcome: {
            value: outcome.value,
            cause: outcome.cause,
            endedAt: instantOf(outcome.changedAt)
          }
        }
      })
    const placesTaken = new Map<string, number>()
    const queue = waysIn.queued().map(({ tracker, ticket }) => {
      const place = (placesTaken.get(tracker) ?? 0) + 1
      placesTaken.set(tracker, place)

      return {
        tracker,
        key: ticket.key,
        title: ticket.title,
        url: ticket.url,
        place,
        blocker: ticket.blocker,
        startFailure: ticket.startFailure
      }
    })

    return {
      liveCount: live.length,
      workers: live,
      finished,
      queue,
      freePlaces: await workers.freePlaces(),
      you: { isAllowedStarter: isStarter(context.run.user) }
    }
  })
}
