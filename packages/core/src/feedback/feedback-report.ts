import { createHash } from 'node:crypto'
import { z } from 'zod'
import { SUBMIT_FEEDBACK_TEXT } from '#/prompts/feedback.ts'
import type { AgentMetadata } from '#/session/metadata.ts'

export const SCHEMA_VERSION = 1

export const FEEDBACK_PLUGIN = 'workcell/feedback'

export const REPORTS_PER_SESSION = 5

const MAX_TEXT_LENGTH = 4000

const TOOL_NAME = /^[\w.-]{1,40}$/u

const SKILL_NAME = /^[\w.:-]{1,80}$/u

const FILLER_TEXTS = new Set([
  '',
  'na',
  'none',
  'noop',
  'null',
  'placeholder',
  'tbd',
  'test',
  'todo',
  'undefined'
])

const reportTextSchema = z.string().trim().max(MAX_TEXT_LENGTH)

export const reportInputSchema = z.object({
  kind: z
    .enum(['missing', 'broken', 'confusing', 'idea'])
    .describe(SUBMIT_FEEDBACK_TEXT.kind),
  impact: z
    .enum(['blocked', 'worked_around', 'friction'])
    .optional()
    .describe(SUBMIT_FEEDBACK_TEXT.impact),
  observed: reportTextSchema.describe(SUBMIT_FEEDBACK_TEXT.observed),
  expected: reportTextSchema.describe(SUBMIT_FEEDBACK_TEXT.expected),
  tool: z
    .string()
    .trim()
    .regex(TOOL_NAME)
    .optional()
    .describe(SUBMIT_FEEDBACK_TEXT.tool),
  skill: z
    .string()
    .trim()
    .regex(SKILL_NAME)
    .optional()
    .describe(SUBMIT_FEEDBACK_TEXT.skill),
  source: z.enum(['agent', 'user']).describe(SUBMIT_FEEDBACK_TEXT.source)
})

const feedbackReportSchema = reportInputSchema.extend({
  schemaVersion: z.literal(SCHEMA_VERSION),
  fingerprint: z.string(),
  failureCode: z.string().optional(),
  id: z.string(),
  at: z.string(),
  harness: z.string(),
  agent: z.string().optional(),
  model: z.string(),
  task: z.string().optional(),
  threadId: z.string(),
  threadLink: z.string().optional(),
  runId: z.string(),
  reporter: z.string().optional(),
  version: z.string()
})

export type FeedbackReport = z.infer<typeof feedbackReportSchema>

const feedbackPluginStateSchema = z.object({
  reports: z.array(feedbackReportSchema),
  sent: z.number().default(0),
  failures: z
    .record(
      z.string(),
      z.object({
        lastCode: z.string(),
        at: z.number(),
        counts: z.record(z.string(), z.number())
      })
    )
    .default({})
})

export type FeedbackPluginState = z.infer<typeof feedbackPluginStateSchema>

function feedbackStateOf(plugins: Record<string, unknown>) {
  return feedbackPluginStateSchema.safeParse(plugins[FEEDBACK_PLUGIN]).data
}

export function feedbackReportsOf(plugins: Record<string, unknown>) {
  return feedbackStateOf(plugins)?.reports ?? []
}

export function toolFailureCountsOf(plugins: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(feedbackStateOf(plugins)?.failures ?? {}).map(
      ([tool, { counts }]) => {
        return [tool, counts]
      }
    )
  )
}

export type DeliverFeedback = (
  report: FeedbackReport,
  options: { signal: AbortSignal }
) => Promise<void>

export type FeedbackOptions = {
  deliver?: DeliverFeedback
  privateNames?: readonly string[]
  threadLink?: (thread: {
    threadId: string
    metadata: AgentMetadata | null
  }) => string | undefined
  deliveryTimeoutMs?: number
}

export function fingerprintOf({
  kind,
  tool = '',
  skill = ''
}: z.infer<typeof reportInputSchema>) {
  return createHash('sha256').update(`${kind}:${tool}:${skill}`).digest('hex')
}

export function isFiller(text: string) {
  return FILLER_TEXTS.has(text.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, ''))
}
