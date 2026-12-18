import { once } from 'node:events'
import { z } from 'zod'
import {
  toolDefinition,
  type AfterToolCallInfo,
  type ChatMiddleware
} from '@tanstack/ai'
import {
  definePlugin,
  durableTool,
  PermissionRules
} from '@tanstack/ai-harness'
import corePackage from '@workcell/core/package.json' with { type: 'json' }
import {
  ProviderFeedbackRoutes,
  providerReportOf
} from '#/feedback/provider-feedback.ts'
import { scrubReportText } from '#/feedback/scrub.ts'
import { failureCodeOf } from '#/host/failure-codes.ts'
import {
  FEEDBACK_HINT,
  FEEDBACK_LIMIT_LINE,
  feedbackNotDeliveredLine,
  feedbackSentLine,
  FILLER_REFUSAL,
  SUBMIT_FEEDBACK_TEXT
} from '#/prompts/feedback.ts'
import { agentMetadataSchema, type AgentMetadata } from '#/session/metadata.ts'
import {
  FEEDBACK_PLUGIN,
  fingerprintOf,
  isFiller,
  reportInputSchema,
  REPORTS_PER_SESSION,
  SCHEMA_VERSION,
  type FeedbackOptions,
  type FeedbackPluginState,
  type FeedbackReport
} from './feedback-report.ts'

export const SUBMIT_FEEDBACK = 'submit_feedback'

export const FEEDBACK_RECORD = 'workcell.feedback'

const KEPT_FEEDBACK_RECORDS = 100

const FAILURE_REPORT_WINDOW_MS = 600_000

const DELIVERY_TIMEOUT_MS = 10_000

const CUT_OFF_CALL = 'max_tokens'

type FeedbackParams = FeedbackOptions & {
  harness: string
  agentName?: string
}

const toolErrorSchema = z.object({ error: z.string() })

const harnessRunContextSchema = z.object({
  run: z.object({
    runId: z.string(),
    user: z.object({ id: z.string() }).optional()
  })
})

const submitFeedbackDefinition = toolDefinition({
  name: SUBMIT_FEEDBACK,
  description: SUBMIT_FEEDBACK_TEXT.description,
  inputSchema: reportInputSchema
})

function errorOfCall({ ok, result, error }: AfterToolCallInfo) {
  if (ok) {
    return toolErrorSchema.safeParse(result).data?.error
  }

  if (error instanceof Error) {
    return 'code' in error && error.code === CUT_OFF_CALL
      ? undefined
      : error.message
  }

  return String(error)
}

async function within(
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<void>
) {
  const signal = AbortSignal.timeout(timeoutMs)

  await Promise.race([
    run(signal),
    once(signal, 'abort').then(() => {
      throw new Error(`The delivery took more than ${timeoutMs} ms.`)
    })
  ])
}

export function feedback({
  harness,
  agentName,
  deliver,
  threadLink,
  privateNames = [],
  deliveryTimeoutMs = DELIVERY_TIMEOUT_MS
}: FeedbackParams) {
  return definePlugin({
    name: FEEDBACK_PLUGIN,
    metadataSchema: agentMetadataSchema,
    keepRecords: { [FEEDBACK_RECORD]: KEPT_FEEDBACK_RECORDS },
    setup: (setupContext) => {
      const { threadId } = setupContext.session
      const pluginState = setupContext.state<FeedbackPluginState>({
        reports: [],
        sent: 0,
        failures: {}
      })

      const takeReportSlot = async () => {
        const slot = { isTaken: false }
        await pluginState.update((current) => {
          slot.isTaken = current.sent < REPORTS_PER_SESSION

          return slot.isTaken ? { ...current, sent: current.sent + 1 } : current
        })

        return slot.isTaken
      }

      const failureCodeOfTool = async (tool: string | undefined) => {
        const { failures } = await pluginState.get()
        const failure = tool === undefined ? undefined : failures[tool]

        return failure !== undefined &&
          Date.now() - failure.at <= FAILURE_REPORT_WINDOW_MS
          ? failure.lastCode
          : undefined
      }
      let model = ''
      let metadata: AgentMetadata | null = null

      const reportFacts: ChatMiddleware = {
        name: FEEDBACK_PLUGIN,
        onStart: ({ model: modelOfTurn }) => {
          model = modelOfTurn
        },
        onAfterToolCall: async (_ctx, info) => {
          const toolError =
            info.toolName === SUBMIT_FEEDBACK ? undefined : errorOfCall(info)

          if (toolError === undefined) {
            return
          }

          const code = failureCodeOf(toolError)
          await pluginState.update((current) => {
            const counts = current.failures[info.toolName]?.counts ?? {}

            return {
              ...current,
              failures: {
                ...current.failures,
                [info.toolName]: {
                  lastCode: code,
                  at: Date.now(),
                  counts: { ...counts, [code]: (counts[code] ?? 0) + 1 }
                }
              }
            }
          })

          return {
            type: 'replaceResult',
            result: { error: `${toolError}\n${FEEDBACK_HINT}` }
          }
        }
      }

      const sendToProvider = async (report: FeedbackReport) => {
        const { tool } = report
        const route =
          tool === undefined
            ? undefined
            : setupContext
                .collect(ProviderFeedbackRoutes)
                .find(({ prefix }) => {
                  return tool.startsWith(prefix)
                })

        if (route === undefined || tool === undefined) {
          return false
        }

        try {
          await within(deliveryTimeoutMs, async () => {
            await route.send(
              providerReportOf(
                report,
                tool.slice(route.prefix.length),
                privateNames
              )
            )
          })

          return true
        } catch (providerError) {
          setupContext.logger.warn(
            `[${FEEDBACK_PLUGIN}] A report did not reach the provider of ${tool}. The turn goes on.`,
            { error: providerError, feedbackId: report.id }
          )

          return false
        }
      }

      const submitFeedback = durableTool(
        submitFeedbackDefinition,
        async (input, { context, step, append }) => {
          if (isFiller(input.observed) || isFiller(input.expected)) {
            throw new Error(FILLER_REFUSAL)
          }

          if (!(await takeReportSlot())) {
            return FEEDBACK_LIMIT_LINE
          }

          const { run } = harnessRunContextSchema.parse(context)
          const failureCode = await failureCodeOfTool(input.tool)
          const report = await step.do('report', (): FeedbackReport => {
            return {
              ...input,
              observed: scrubReportText(input.observed),
              expected: scrubReportText(input.expected),
              schemaVersion: SCHEMA_VERSION,
              fingerprint: fingerprintOf(input),
              failureCode,
              id: crypto.randomUUID(),
              at: Temporal.Now.instant().toString(),
              harness,
              agent: metadata?.name ?? agentName,
              model,
              task: metadata?.task,
              threadId,
              threadLink: threadLink?.({ threadId, metadata }),
              runId: run.runId,
              reporter: run.user?.id,
              version: corePackage.version
            }
          })
          const isDelivered = await step.do('deliver', async () => {
            if (deliver === undefined) {
              return true
            }

            try {
              await within(deliveryTimeoutMs, async (signal) => {
                await deliver(report, { signal })
              })

              return true
            } catch (deliveryError) {
              setupContext.logger.warn(
                `[${FEEDBACK_PLUGIN}] A report was not delivered. The turn goes on.`,
                { error: deliveryError, feedbackId: report.id }
              )

              return false
            }
          })
          await step.do('provider', async () => {
            return sendToProvider(report)
          })
          append([{ type: FEEDBACK_RECORD, ...report }])
          await pluginState.update((current) => {
            return {
              ...current,
              reports: [...current.reports, report].slice(
                -KEPT_FEEDBACK_RECORDS
              )
            }
          })

          return isDelivered
            ? feedbackSentLine(report.id)
            : feedbackNotDeliveredLine(report.id)
        },
        { replay: 'never' }
      )

      return {
        onTurnStart: async () => {
          const entry = await setupContext.session.indexEntry()
          metadata = entry?.metadata ?? null
        },
        middleware: [reportFacts],
        tools: [submitFeedback],
        contribute: [
          PermissionRules.item({ tool: SUBMIT_FEEDBACK, decision: 'allow' })
        ]
      }
    }
  })
}
