import {
  metrics,
  trace,
  type Attributes,
  type Meter,
  type MeterProvider,
  type Span,
  type Tracer,
  type TracerProvider
} from '@opentelemetry/api'
import type {
  ChatMiddleware,
  ChatMiddlewareContext,
  TokenUsage
} from '@tanstack/ai'
import { definePlugin } from '@tanstack/ai-harness'
import {
  otelMiddleware,
  type OtelSpanInfo
} from '@tanstack/ai/middlewares/otel'
import type { ModelPricing } from '#/budget/spending.ts'
import { SummaryMiddleware } from '#/host/durable-compaction.ts'
import { agentMetadataSchema, type AgentMetadata } from '#/session/metadata.ts'

const TELEMETRY_PLUGIN = 'workcell/worker-telemetry'

const INSTRUMENTATION_SCOPE = 'workcell'

const COST_ATTRIBUTE = 'gen_ai.usage.cost'

export type WorkerObservability = {
  tracerProvider?: TracerProvider
  meterProvider?: MeterProvider
}

type WorkerTelemetryParams = WorkerObservability & {
  pricing: ModelPricing
}

type ChatUsages = {
  usages: TokenUsage[]
  usageOfOpenSpan?: TokenUsage
}

export function taskAttributes(
  threadId: string,
  metadata?: AgentMetadata
): Attributes {
  const attributes = {
    'gen_ai.conversation.id': threadId,
    'gen_ai.agent.name': metadata?.name,
    'workcell.task.repository': metadata?.repository,
    'workcell.task.entry_skill': metadata?.entrySkill,
    'workcell.task.subject': metadata?.subject,
    'workcell.retro.week_cost_usd': metadata?.weekCostUsd
  }

  return Object.fromEntries(
    Object.entries(attributes).filter(
      (entry): entry is [string, string | number] => {
        return entry[1] !== undefined
      }
    )
  )
}

function subagentAttributes({
  subagentRunId,
  subagentName
}: ChatMiddlewareContext): Attributes {
  return subagentRunId === undefined
    ? {}
    : {
        'workcell.subagent.run_id': subagentRunId,
        'workcell.subagent.name': subagentName ?? ''
      }
}

export function workcellTracer({
  tracerProvider = trace.getTracerProvider()
}: WorkerObservability = {}) {
  return tracerProvider.getTracer(INSTRUMENTATION_SCOPE)
}

type TracedCallsParams = {
  tracer: Tracer
  meter: Meter
  pricing: ModelPricing
  attributesOf: (call: OtelSpanInfo['ctx']) => Attributes
}

export function tracedCalls({
  tracer,
  meter,
  pricing,
  attributesOf
}: TracedCallsParams): ChatMiddleware[] {
  const usagesOfChats = new WeakMap<ChatMiddlewareContext, ChatUsages>()

  const usagesOf = (chat: ChatMiddlewareContext) => {
    return usagesOfChats.getOrInsertComputed(chat, () => {
      return { usages: [] }
    })
  }

  const priceUnpricedSpan = (info: OtelSpanInfo, span: Span) => {
    if (info.kind === 'iteration') {
      const chatUsages = usagesOf(info.ctx)
      const usage = chatUsages.usageOfOpenSpan
      chatUsages.usageOfOpenSpan = undefined

      if (usage !== undefined && usage.cost === undefined) {
        span.setAttribute(
          COST_ATTRIBUTE,
          pricing.costOfCall(info.ctx.model, usage)
        )
      }
    }

    if (info.kind === 'chat') {
      const { usages } = usagesOf(info.ctx)
      usagesOfChats.delete(info.ctx)

      if (
        usages.some(({ cost }) => {
          return cost === undefined
        })
      ) {
        span.setAttribute(
          COST_ATTRIBUTE,
          usages.reduce((total, usage) => {
            return total + pricing.costOfCall(info.ctx.model, usage)
          }, 0)
        )
      }
    }
  }

  return [
    {
      name: TELEMETRY_PLUGIN,
      onUsage: (chat, usage) => {
        const chatUsages = usagesOf(chat)
        chatUsages.usages.push(usage)
        chatUsages.usageOfOpenSpan = usage
      }
    },
    otelMiddleware({
      tracer,
      meter,
      attributeEnricher: ({ ctx: chat }) => {
        return {
          'gen_ai.provider.name': chat.provider,
          ...attributesOf(chat)
        }
      },
      onSpanEnd: priceUnpricedSpan
    })
  ]
}

export function workcellMeter({
  meterProvider = metrics.getMeterProvider()
}: WorkerObservability = {}) {
  return meterProvider.getMeter(INSTRUMENTATION_SCOPE)
}

export function workerTelemetry({
  tracerProvider,
  meterProvider,
  pricing
}: WorkerTelemetryParams) {
  const tracer = workcellTracer({ tracerProvider })
  const meter = workcellMeter({ meterProvider })

  return definePlugin({
    name: TELEMETRY_PLUGIN,
    metadataSchema: agentMetadataSchema,
    setup: (setupContext) => {
      const { threadId } = setupContext.session
      let attributes = taskAttributes(threadId)
      const middleware = tracedCalls({
        tracer,
        meter,
        pricing,
        attributesOf: (chat) => {
          return {
            ...attributes,
            'harness.run_id': chat.runId,
            ...('subagentRunId' in chat ? subagentAttributes(chat) : {})
          }
        }
      })

      return {
        onTurnStart: async () => {
          const entry = await setupContext.session.indexEntry()
          attributes = taskAttributes(threadId, entry?.metadata)
        },
        middleware,
        agentMiddleware: middleware,
        contribute: middleware.map((traced) => {
          return SummaryMiddleware.item(traced)
        })
      }
    }
  })
}
