import { z } from 'zod'

export const taskOutcomeSchema = z.object({
  value: z.enum(['success', 'flawed', 'blocked', 'manual']),
  cause: z.string().optional(),
  costUsd: z.number(),
  budgetUsd: z.number().optional(),
  changedAt: z.number()
})

export type TaskOutcome = z.infer<typeof taskOutcomeSchema>

export type TaskEnd = Pick<TaskOutcome, 'value' | 'cause'> & {
  endedAt?: number
}

export const interventionSchema = z.object({
  id: z.string(),
  kind: z.enum([
    'message',
    'answer',
    'budget',
    'approval',
    'stop',
    'commit',
    'merge',
    'takeover'
  ]),
  by: z.string().optional(),
  person: z
    .object({ name: z.string(), avatarUrl: z.string().optional() })
    .optional(),
  at: z.number(),
  cause: z.string().optional()
})

export type Intervention = z.infer<typeof interventionSchema>

export const workerMetadataSchema = z.looseObject({
  name: z.string(),
  task: z.string(),
  entrySkill: z.string().optional(),
  repository: z.string(),
  model: z.string().optional(),
  subject: z.string().optional(),
  originThreadId: z.string().optional(),
  chatThreadId: z.string().optional(),
  branch: z.string().optional(),
  pullRequest: z.string().optional(),
  pullRequestRevision: z.string().optional(),
  inputId: z.string().optional(),
  report: z.string().optional(),
  startupMs: z.number().optional(),
  outcome: taskOutcomeSchema.optional(),
  interventions: z.array(interventionSchema).optional(),
  weekCostUsd: z.number().optional()
})

export type WorkerMetadata = z.infer<typeof workerMetadataSchema>

export const agentMetadataSchema = workerMetadataSchema.partial()

export type AgentMetadata = z.infer<typeof agentMetadataSchema>
